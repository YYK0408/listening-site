window.Site = (function () {
  function param(name) {
    return new URLSearchParams(location.search).get(name);
  }

  function formatTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getCategory(code) {
    return (window.CATALOG.categories || []).find(function (c) {
      return c.code === code;
    });
  }

  function getArticles(code) {
    return (window.CATALOG.articles && window.CATALOG.articles[code]) || [];
  }

  function getArticle(id) {
    const code = String(id || "").split("/")[0];
    return getArticles(code).find(function (a) {
      return a.id === id;
    });
  }

  function groupByYear(articles) {
    const map = {};
    articles.forEach(function (a) {
      (map[a.year] = map[a.year] || []).push(a);
    });
    return Object.keys(map)
      .map(Number)
      .sort(function (a, b) { return b - a; })
      .map(function (year) {
        return {
          year: year,
          items: map[year].sort(function (a, b) { return a.month - b.month; })
        };
      });
  }

  function setCrumbs(items) {
    const el = document.getElementById("crumbs");
    if (!el) return;
    el.innerHTML = items
      .map(function (item, index) {
        if (index === items.length - 1) {
          return '<span class="current">' + escapeHtml(item.text) + "</span>";
        }
        return '<a href="' + item.href + '">' + escapeHtml(item.text) + "</a>";
      })
      .join('<span class="sep">›</span>');
  }

  return {
    param: param,
    formatTime: formatTime,
    escapeHtml: escapeHtml,
    getCategory: getCategory,
    getArticles: getArticles,
    getArticle: getArticle,
    groupByYear: groupByYear,
    setCrumbs: setCrumbs
  };
})();
