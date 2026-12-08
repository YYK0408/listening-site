(function () {
  const type = Site.param("type") || "cet6";
  const category = Site.getCategory(type);
  const articles = Site.getArticles(type);

  const crumbItems = [{ text: "练听力", href: "listening.html" }];

  if (category) {
    crumbItems.push({ text: category.name });
    document.title = category.name + "听力真题精听练习 - 精听练习";
    document.getElementById("page-title").textContent = category.name + "听力真题精听练习";
    const years = Site.groupByYear(articles);
    const yearText = years.length
      ? years[years.length - 1].year + "—" + years[0].year + " 年真题"
      : "真题整理中";
    document.getElementById("page-subtitle").textContent =
      yearText + " · 逐句播放、中英字幕对照";
    Site.setCrumbs(crumbItems);
  } else {
    Site.setCrumbs([{ text: "练听力", href: "listening.html" }, { text: "列表" }]);
  }

  const wrap = document.getElementById("timeline");

  if (!articles.length) {
    wrap.innerHTML =
      '<div class="card empty-state" style="margin-top:30px">' +
      "<strong>这里还没有内容</strong>" +
      "该分类的真题正在整理中，先去看看其他分类吧。" +
      "</div>";
    return;
  }

  const groups = Site.groupByYear(articles);

  wrap.innerHTML =
    '<div class="timeline">' +
    groups
      .map(function (group) {
        const items = group.items
          .map(function (item) {
            return (
              '<a class="tl-item" href="article.html?article=' + encodeURIComponent(item.id) + '">' +
              Site.escapeHtml(item.label) +
              (item.duration ? '<span class="dur">' + Site.escapeHtml(item.duration) + "</span>" : "") +
              "</a>"
            );
          })
          .join("");
        return (
          '<div class="tl-group">' +
          '<span class="tl-dot"></span>' +
          '<div class="card tl-card">' +
          '<div class="tl-year">' + group.year + " 年<small>" + group.items.length + " 套</small></div>" +
          '<div class="tl-items">' + items + "</div>" +
          "</div>" +
          "</div>"
        );
      })
      .join("") +
    "</div>";
})();
