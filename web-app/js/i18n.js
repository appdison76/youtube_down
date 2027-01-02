// 여러 나라 말: 한국어 글이 그대로 열쇠다. 값은 [영어, 일본어, 중국어 간체, 중국어 번체] 순서.
// 글을 고치면 여기 열쇠도 같이 고친다. 번역이 없는 글은 한국어로 남는다 (콘솔에서 i18nMissing()으로 찾기)
(function () {
    var CODES = ['en', 'ja', 'zh-CN', 'zh-TW'], KEY = 'melody_lang', dict = {};
    function match(tag) {
        tag = String(tag || '').toLowerCase();
        if (tag.indexOf('ko') === 0) return 'ko';
        if (tag.indexOf('en') === 0) return 'en';
        if (tag.indexOf('ja') === 0) return 'ja';
        if (tag.indexOf('zh') === 0) return /tw|hk|mo|hant/.test(tag) ? 'zh-TW' : 'zh-CN';
        return '';
    }
    function pick() {
        var m = /[?&]lang=([\w-]+)/.exec(location.search), got = m && match(m[1]);
        if (got) return got;
        try { got = match(localStorage.getItem(KEY)); } catch (e) {}
        if (got) return got;
        var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
        for (var i = 0; i < list.length; i++) if (match(list[i])) return match(list[i]);
        return 'en';
    }
    var lang = window.LANG = pick(), at = CODES.indexOf(lang), root = document.documentElement;
    root.lang = lang;
    if (at >= 0) {
        // 번역하기 전의 한국어가 번쩍이지 않게 잠깐 가린다
        root.style.visibility = 'hidden';
        setTimeout(function () { root.style.visibility = ''; }, 2500);
    }
    window.addLang = function (more) { for (var k in more) dict[k] = more[k]; };

    /** 글 하나를 찾는다. 숫자만 다른 글은 숫자 자리를 #으로 적어 둔다 */
    function find(ko) {
        var s = ko.replace(/\s+/g, ' ').trim();
        if (dict[s]) return dict[s][at];
        var nums = [], row = dict[s.replace(/\d[\d.]*/g, function (n) { nums.push(n); return '#'; })];
        return row && nums.length ? row[at].replace(/#/g, function () { return nums.shift(); }) : undefined;
    }
    /** T('영상 {0}개', 3) */
    window.T = function (ko) {
        var args = arguments, s = at < 0 ? ko : find(ko);
        return (s === undefined ? ko : s).replace(/\{(\d)\}/g, function (_, i) { return args[+i + 1]; });
    };
    var ATTRS = ['aria-label', 'placeholder', 'alt'];
    function walk(el) {
        if (/^(SCRIPT|STYLE)$/.test(el.tagName)) return;
        ATTRS.forEach(function (a) { var v = el.getAttribute(a), t = v && find(v); if (t !== undefined && v) el.setAttribute(a, t); });
        if (el.children.length) {
            var html = find(el.innerHTML);
            if (html !== undefined) { el.innerHTML = html; return; }
        }
        Array.prototype.slice.call(el.childNodes).forEach(function (n) {
            if (n.nodeType === 1) walk(n);
            else if (n.nodeType === 3 && n.data.trim()) {
                var t = find(n.data);
                if (t !== undefined) n.data = n.data.replace(/\S[\s\S]*\S|\S/, function () { return t; });
            }
        });
    }
    /** 화면의 글을 모두 바꾼다. 버튼에 기능을 붙이기 전에 부른다 */
    window.translatePage = function () {
        if (at >= 0) {
            walk(document.body);
            document.title = T(document.title);
            Array.prototype.forEach.call(document.querySelectorAll('meta[name=description],meta[name=apple-mobile-web-app-title]'), function (m) { m.content = T(m.content); });
            root.style.visibility = '';
        }
        var box = document.getElementById('lang-select');
        box.value = lang;
        box.addEventListener('change', function () {
            try { localStorage.setItem(KEY, box.value); } catch (e) {}
            var url = new URL(location.href);
            url.searchParams.set('lang', box.value); // 저장이 막힌 브라우저에서도 바뀌게 주소에도 적는다
            location.replace(url);
        });
    };
    window.i18nMissing = function () { return (document.title + '\n' + document.body.innerText).split('\n').filter(function (l) { return /[가-힣]/.test(l); }); };
})();
