(function () {
  const grid = document.getElementById("category-grid");
  const categories = window.CATALOG.categories || [];

  Site.setCrumbs([{ text: "练听力" }]);

  grid.innerHTML = categories
    .map(function (cat) {
      const articles = Site.getArticles(cat.code);
      const available = cat.available && articles.length > 0;
      const href = available ? "list.html?type=" + encodeURIComponent(cat.code) : "javascript:void(0)";
      const meta = available
        ? "共 " + articles.length + " 套 · 可练习"
        : "即将上线";
      return (
        '<a class="card category-card' + (available ? "" : " disabled") + '" href="' + href + '">' +
        '<span class="cat-code">' + Site.escapeHtml(cat.en) + "</span>" +
        '<span class="cat-name">' + Site.escapeHtml(cat.name) + "</span>" +
        '<span class="cat-desc">' + Site.escapeHtml(cat.desc) + "</span>" +
        '<span class="cat-meta">' + meta + "</span>" +
        (available ? '<span class="cat-arrow">开始练习 →</span>' : "") +
        "</a>"
      );
    })
    .join("");
})();
