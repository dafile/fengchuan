(function () {
    'use strict';

    var rows = document.getElementById('rows');
    var pageCache = [];
    var selected = {};
    var currentOffset = 0;
    var currentLimit = 30;
    var currentTotal = 0;

    function toLogin() {
        location.href = '/login';
    }

    function guarded(url, options) {
        return fetch(url, options).then(function (response) {
            if (response.status === 401) {
                toLogin();
                throw new Error('401');
            }
            return response;
        });
    }

    function fmtSize(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / 1048576).toFixed(1) + ' MB';
    }

    function fmtTime(timestamp) {
        if (!timestamp) return '-';
        var date = new Date(timestamp * 1000);
        var pad = function (value) { return value < 10 ? '0' + value : value; };
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
            ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds());
    }

    function esc(value) {
        return String(value).replace(/[&<>"']/g, function (char) {
            return {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            }[char];
        });
    }

    function loadStats() {
        guarded('/api/stats').then(function (response) {
            return response.json();
        }).then(function (stats) {
            document.getElementById('st-text').textContent = stats.text;
            document.getElementById('st-file').textContent = stats.file;
            document.getElementById('st-link').textContent = stats.link;
            document.getElementById('st-size').textContent = fmtSize(stats.totalSize || 0);
        }).catch(function () {});
    }

    function filterValue(value) {
        if (!value) return 0;
        var timestamp = new Date(value).getTime();
        return isNaN(timestamp) ? 0 : Math.floor(timestamp / 1000);
    }

    function filterQuery() {
        var parts = [
            'offset=' + encodeURIComponent(currentOffset),
            'limit=' + encodeURIComponent(currentLimit)
        ];
        var query = document.getElementById('filter-q').value.trim();
        var type = document.getElementById('filter-type').value;
        var start = filterValue(document.getElementById('filter-start').value);
        var end = filterValue(document.getElementById('filter-end').value);
        if (query) parts.push('q=' + encodeURIComponent(query));
        if (type) parts.push('type=' + encodeURIComponent(type));
        if (start) parts.push('start=' + start);
        if (end) parts.push('end=' + end);
        return parts.join('&');
    }

    function updateSelectionUI() {
        var count = Object.keys(selected).length;
        document.getElementById('selection-count').textContent = '已选 ' + count + ' 条';
        document.getElementById('btn-delete-selected').disabled = count === 0;
        var pageIDs = pageCache.map(function (entry) { return entry.ID; });
        var allSelected = pageIDs.length > 0 && pageIDs.every(function (id) { return selected[id]; });
        var selectPage = document.getElementById('select-page');
        selectPage.checked = allSelected;
        selectPage.indeterminate = !allSelected && pageIDs.some(function (id) { return selected[id]; });
    }

    function updatePager() {
        var pages = Math.max(1, Math.ceil(currentTotal / currentLimit));
        var page = Math.min(pages, Math.floor(currentOffset / currentLimit) + 1);
        document.getElementById('page-info').textContent = '第 ' + page + ' / ' + pages + ' 页，共 ' + currentTotal + ' 条';
        document.getElementById('page-prev').disabled = currentOffset <= 0;
        document.getElementById('page-next').disabled = currentOffset + currentLimit >= currentTotal;
        updateSelectionUI();
    }

    function addCell(row, text, className) {
        var cell = document.createElement('td');
        cell.className = className || '';
        if (text instanceof Node) cell.appendChild(text);
        else cell.textContent = text;
        row.appendChild(cell);
        return cell;
    }

    function renderList() {
        rows.innerHTML = '';
        if (!pageCache.length) {
            rows.innerHTML = '<tr><td colspan="6" class="text-center text-overlay1 py-10">' +
                '<i class="fas fa-inbox text-2xl block mb-2"></i>暂无记录</td></tr>';
            return;
        }
        pageCache.forEach(function (entry) {
            var row = document.createElement('tr');
            row.className = 'row border-b border-surface0';

            var checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = !!selected[entry.ID];
            checkbox.setAttribute('aria-label', '选择记录');
            checkbox.addEventListener('change', function () {
                if (checkbox.checked) selected[entry.ID] = 1;
                else delete selected[entry.ID];
                updateSelectionUI();
            });
            addCell(row, checkbox, 'px-4 py-2.5');

            var badge = entry.Type === 'text' ? '<span class="badge badge-text">文本</span>'
                : (entry.Type === 'file' ? '<span class="badge badge-file">文件</span>'
                : '<span class="badge badge-link">链接</span>');
            var badgeCell = addCell(row, '', 'px-4 py-2.5');
            badgeCell.innerHTML = badge;

            var text = entry.Type === 'text' ? (entry.Content || '') : (entry.Filename || '');
            var shown = text.length > 80 ? text.slice(0, 80) + '…' : text;
            var contentCell = addCell(row, '', 'px-4 py-2.5 td-content');
            contentCell.innerHTML = '<div class="ellip" title="' + esc(text) + '">' + esc(shown) + '</div>';

            var source = document.createElement('span');
            source.className = 'mono';
            source.textContent = entry.From || '-';
            var sourceCell = addCell(row, source, 'px-4 py-2.5 text-xs');
            if (entry.Sender) {
                var sender = document.createElement('span');
                sender.className = 'text-overlay1';
                sender.textContent = '（' + entry.Sender + '）';
                sourceCell.appendChild(document.createTextNode(' '));
                sourceCell.appendChild(sender);
            }

            addCell(row, fmtTime(entry.Ts), 'px-4 py-2.5 text-xs text-overlay1 mono');

            var actionCell = addCell(row, '', 'px-4 py-2.5 text-right');
            var deleteButton = document.createElement('button');
            deleteButton.className = 'text-xs text-overlay1 hover:text-red transition-colors';
            deleteButton.textContent = '删除';
            deleteButton.addEventListener('click', function () {
                if (!confirm('删除这条记录？')) return;
                guarded('/delete/' + encodeURI(entry.ID), { method: 'POST' }).then(function () {
                    delete selected[entry.ID];
                    loadAll();
                });
            });
            actionCell.appendChild(deleteButton);
            rows.appendChild(row);
        });
    }

    function loadList(reset) {
        if (reset) {
            currentOffset = 0;
        }
        return guarded('/api/admin/entries?' + filterQuery()).then(function (response) {
            return response.json();
        }).then(function (data) {
            pageCache = data.records || [];
            currentTotal = data.total || 0;
            currentLimit = data.limit || currentLimit;
            if (!pageCache.length && currentTotal > 0 && currentOffset > 0) {
                currentOffset = Math.max(0, currentTotal - currentLimit);
                return loadList(false);
            }
            renderList();
            updatePager();
        }).catch(function () {});
    }

    function loadAll() {
        loadStats();
        loadList(true);
    }

    document.getElementById('refresh').addEventListener('click', function () {
        loadAll();
        document.getElementById('tip').textContent = '已刷新 ' + new Date().toLocaleTimeString();
    });

    document.getElementById('logout').addEventListener('click', function () {
        fetch('/api/logout', { method: 'POST' }).then(function () {
            toLogin();
        });
    });

    document.getElementById('filter-apply').addEventListener('click', function () {
        var start = document.getElementById('filter-start').value;
        var end = document.getElementById('filter-end').value;
        if (start && end && filterValue(start) > filterValue(end)) {
            alert('开始时间不能晚于结束时间');
            return;
        }
        selected = {};
        loadList(true);
    });

    document.getElementById('filter-reset').addEventListener('click', function () {
        document.getElementById('filter-q').value = '';
        document.getElementById('filter-type').value = '';
        document.getElementById('filter-start').value = '';
        document.getElementById('filter-end').value = '';
        selected = {};
        loadList(true);
    });

    document.getElementById('page-size').addEventListener('change', function () {
        currentLimit = parseInt(this.value, 10) || 30;
        selected = {};
        loadList(true);
    });

    document.getElementById('page-prev').addEventListener('click', function () {
        if (currentOffset <= 0) return;
        currentOffset = Math.max(0, currentOffset - currentLimit);
        loadList(false);
    });

    document.getElementById('page-next').addEventListener('click', function () {
        if (currentOffset + currentLimit >= currentTotal) return;
        currentOffset += currentLimit;
        loadList(false);
    });

    document.getElementById('select-page').addEventListener('change', function () {
        var checked = this.checked;
        pageCache.forEach(function (entry) {
            if (checked) selected[entry.ID] = 1;
            else delete selected[entry.ID];
        });
        rows.querySelectorAll('input[aria-label="选择记录"]').forEach(function (checkbox) {
            checkbox.checked = checked;
        });
        updateSelectionUI();
    });

    document.getElementById('btn-delete-selected').addEventListener('click', function () {
        var ids = Object.keys(selected);
        if (!ids.length || !confirm('删除选中的 ' + ids.length + ' 条记录？此操作不可恢复！')) return;
        guarded('/api/delete-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(ids)
        }).then(function () {
            selected = {};
            loadAll();
            document.getElementById('tip').textContent = '已删除选中记录';
        });
    });

    document.getElementById('btn-clear').addEventListener('click', function () {
        if (!confirm('确认清空全部记录？此操作不可恢复！')) return;
        guarded('/api/admin/delete-all', { method: 'POST' }).then(function () {
            selected = {};
            loadAll();
            document.getElementById('tip').textContent = '已清空';
        });
    });

    document.getElementById('btn-export').addEventListener('click', function () {
        guarded('/api/entries').then(function (response) {
            return response.json();
        }).then(function (list) {
            var lines = [];
            list.forEach(function (entry) {
                if (entry.Type !== 'text') return;
                lines.push('[' + fmtTime(entry.Ts) + '] ' + (entry.Sender ? '<' + entry.Sender + '> ' : '') +
                    (entry.From || '') + ' :: ' + entry.Content);
            });
            var blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
            var link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'lanchat-text-' + Date.now() + '.txt';
            link.click();
            URL.revokeObjectURL(link.href);
        });
    });

    document.getElementById('btn-zipall').addEventListener('click', function () {
        guarded('/api/entries').then(function (response) {
            return response.json();
        }).then(function (list) {
            var ids = list.map(function (entry) { return entry.ID; });
            if (!ids.length) {
                alert('没有可打包的内容');
                return;
            }
            document.getElementById('tip').textContent = '打包中…';
            return guarded('/api/batch-download', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(ids)
            }).then(function (response) {
                return response.blob();
            }).then(function (blob) {
                var link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = 'lanchat-all-' + Date.now() + '.zip';
                link.click();
                URL.revokeObjectURL(link.href);
                document.getElementById('tip').textContent = '已打包';
            });
        }).catch(function () {});
    });

    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)');
    var serverDefaultTheme = 'auto';

    function userTheme() {
        try {
            return localStorage.getItem('lc_theme');
        } catch (error) {
            return null;
        }
    }

    function setUserTheme(theme) {
        try {
            if (theme) localStorage.setItem('lc_theme', theme);
            else localStorage.removeItem('lc_theme');
        } catch (error) {}
    }

    function applyThemeAttr(theme) {
        if (theme === 'dark') document.documentElement.classList.add('dark');
        else document.documentElement.classList.remove('dark');
    }

    function effectiveTheme() {
        var user = userTheme();
        var base = user || serverDefaultTheme;
        if (base === 'auto') return prefersDark.matches ? 'dark' : 'light';
        return base;
    }

    function refreshTheme() {
        applyThemeAttr(effectiveTheme());
        var user = userTheme();
        var icon = user === 'dark' ? 'fa-moon' : (user === 'light' ? 'fa-sun' : 'fa-circle-half-stroke');
        document.getElementById('theme-btn').innerHTML = '<i class="fas ' + icon + '"></i>';
    }

    document.getElementById('theme-btn').addEventListener('click', function () {
        var current = userTheme() || 'auto';
        var next = current === 'auto' ? 'light' : (current === 'light' ? 'dark' : 'auto');
        setUserTheme(next === 'auto' ? null : next);
        refreshTheme();
    });
    prefersDark.addEventListener('change', refreshTheme);

    function markSeg(theme) {
        document.querySelectorAll('#theme-seg button').forEach(function (button) {
            button.classList.toggle('active', button.getAttribute('data-theme') === theme);
        });
    }

    document.querySelectorAll('#theme-seg button').forEach(function (button) {
        button.addEventListener('click', function () {
            var theme = button.getAttribute('data-theme');
            guarded('/api/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ defaultTheme: theme })
            }).then(function () {
                serverDefaultTheme = theme;
                markSeg(theme);
                refreshTheme();
                document.getElementById('tip').textContent = '默认主题已保存';
            }).catch(function () {});
        });
    });

    function renderMarkdown(container, markdown) {
        if (!window.marked) {
            container.textContent = markdown;
            return;
        }
        try {
            var doc = new DOMParser().parseFromString(marked.parse(markdown), 'text/html');
            doc.body.querySelectorAll('script,style,iframe,object,embed,form,input,button,svg,math,link,meta').forEach(function (node) {
                node.remove();
            });
            container.replaceChildren.apply(container, Array.prototype.slice.call(doc.body.childNodes));
        } catch (error) {
            container.textContent = markdown;
        }
    }

    document.getElementById('cl-btn').addEventListener('click', function () {
        fetch('/api/changelog').then(function (response) {
            return response.text();
        }).then(function (text) {
            renderMarkdown(document.getElementById('cl-body'), text);
            document.getElementById('cl-modal').classList.remove('hidden');
        }).catch(function () {});
    });
    document.getElementById('cl-close').addEventListener('click', function () {
        document.getElementById('cl-modal').classList.add('hidden');
    });
    document.getElementById('cl-modal').addEventListener('click', function (event) {
        if (event.target === document.getElementById('cl-modal')) {
            document.getElementById('cl-modal').classList.add('hidden');
        }
    });

    guarded('/api/version').then(function (response) {
        return response.json();
    }).then(function (version) {
        document.getElementById('ver').textContent = version.version || '';
    }).catch(function () {});

    guarded('/api/settings').then(function (response) {
        return response.json();
    }).then(function (settings) {
        serverDefaultTheme = settings.defaultTheme || 'auto';
        markSeg(serverDefaultTheme);
        refreshTheme();
        document.getElementById('ttl-input').value = settings.sessionTTL || '';
        document.getElementById('history-days-input').value = settings.chatHistoryDays || 2;
    }).catch(function () {});

    document.getElementById('ttl-save').addEventListener('click', function () {
        var value = document.getElementById('ttl-input').value.trim();
        if (!value) {
            document.getElementById('tip').textContent = '请输入如 10m / 30m / 1h';
            return;
        }
        guarded('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionTTL: value })
        }).then(function (response) {
            if (response.status === 400) {
                document.getElementById('tip').textContent = '格式无效：如 10m / 1h / 30（分钟）';
                return;
            }
            document.getElementById('tip').textContent = '会话过期时间已保存（对新登录生效）';
        }).catch(function () {});
    });

    document.getElementById('history-days-save').addEventListener('click', function () {
        var value = parseInt(document.getElementById('history-days-input').value, 10);
        if (!Number.isFinite(value) || value < 1 || value > 365) {
            document.getElementById('tip').textContent = '聊天记录范围需为 1 到 365 天';
            return;
        }
        guarded('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chatHistoryDays: value })
        }).then(function (response) {
            if (response.status === 400) {
                document.getElementById('tip').textContent = '聊天记录范围需为 1 到 365 天';
                return;
            }
            document.getElementById('tip').textContent = '聊天记录默认展示范围已保存';
        }).catch(function () {});
    });

    refreshTheme();
    loadAll();
})();
