(function () {
  const audio = document.getElementById("audio");
  const captionsEl = document.getElementById("captions");
  const progressEl = document.getElementById("progress");
  const progressFill = document.getElementById("progress-fill");
  const playBtn = document.getElementById("play");
  const timeEl = document.getElementById("current-time");
  const durationEl = document.getElementById("duration");
  const curIndexEl = document.getElementById("cur-index");
  const totalEl = document.getElementById("total-count");
  const toggleEn = document.getElementById("toggle-en");
  const toggleCn = document.getElementById("toggle-cn");
  const toggleDictation = document.getElementById("toggle-dictation");
  const toggleAutonext = document.getElementById("toggle-autonext");
  const toggleRepeat = document.getElementById("toggle-repeat");
  const speedBadge = document.getElementById("speed-badge");
  const selectFont = document.getElementById("select-font");
  const input = document.getElementById("dictation-input");
  const answerEl = document.getElementById("dictation-answer");
  const resultEl = document.getElementById("dictation-result");

  let article = null;
  let sentences = [];
  let current = 0;
  let repeatLoop = false;
  let endHandled = false;
  let autonext = false;
  let playbackSpeed = 1;
  let pendingSeek = null;
  let lastTime = 0;
  let dictationStore = {};
  let dictationKey = "";

  const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

  const settingsKey = "listening-settings-v1";
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(settingsKey) || "{}") || {};
  } catch (e) {
    saved = {};
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        settingsKey,
        JSON.stringify({
          showEn: toggleEn.checked,
          showCn: toggleCn.checked,
          repeatLoop: toggleRepeat.checked,
          speed: String(playbackSpeed),
          font: selectFont.value,
          autonext: toggleAutonext.checked
        })
      );
    } catch (e) {
      /* localStorage 不可用时忽略 */
    }
  }

  function applySettings() {
    toggleEn.checked = saved.showEn !== false;
    toggleCn.checked = saved.showCn === true;
    toggleRepeat.checked = saved.repeatLoop === true;
    const savedSpeed = Number(saved.speed);
    playbackSpeed = SPEEDS.indexOf(savedSpeed) >= 0 ? savedSpeed : 1;
    selectFont.value = saved.font || "1.75rem";
    if (!selectFont.value) selectFont.value = "1.75rem";
    toggleAutonext.checked = saved.autonext === true;
    // 「自动下一句」与「循环当前句」互斥，旧设置同时开启时保留自动下一句
    if (toggleAutonext.checked && toggleRepeat.checked) toggleRepeat.checked = false;

    document.body.classList.toggle("hide-en", !toggleEn.checked);
    document.body.classList.toggle("show-translation", toggleCn.checked);
    document.body.style.setProperty("--caption-size", selectFont.value);
    repeatLoop = toggleRepeat.checked;
    audio.playbackRate = playbackSpeed;
    speedBadge.textContent = "x" + playbackSpeed;
    autonext = toggleAutonext.checked;
  }

  function fail(message) {
    captionsEl.innerHTML =
      '<div class="empty-state"><strong>内容加载失败</strong>' + Site.escapeHtml(message) + "</div>";
  }

  function renderCaptions() {
    captionsEl.innerHTML = sentences
      .map(function (sentence, index) {
        return (
          '<div class="sentence' + (index === 0 ? " active" : "") + '" data-index="' + index + '">' +
          '<div class="en" lang="en">' + Site.escapeHtml(sentence.en) + "</div>" +
          (sentence.cn ? '<div class="cn" lang="zh-CN">' + Site.escapeHtml(sentence.cn) + "</div>" : "") +
          "</div>"
        );
      })
      .join("");
    totalEl.textContent = sentences.length;
  }

  function setCurrent(index, scroll) {
    if (!sentences.length) return;
    index = Math.max(0, Math.min(sentences.length - 1, index));
    const changed = index !== current;
    current = index;
    endHandled = false;

    const items = captionsEl.querySelectorAll(".sentence");
    items.forEach(function (el, i) {
      el.classList.toggle("active", i === current);
    });
    curIndexEl.textContent = current + 1;

    if (scroll !== false) scrollToActive();
    if (changed && toggleDictation.checked) loadDictationSentence();
  }

  function scrollToActive() {
    const active = captionsEl.querySelector(".sentence.active");
    if (!active) return;
    const box = captionsEl.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    if (rect.top < box.top + 6 || rect.bottom > box.bottom - 6) {
      captionsEl.scrollTop += rect.top - box.top - captionsEl.clientHeight / 2 + rect.height / 2;
    }
  }

  function indexAt(time) {
    let lo = 0;
    let hi = sentences.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sentences[mid].start <= time) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }

  function updateProgress() {
    const duration = audio.duration || 0;
    const time = audio.currentTime || 0;
    const percent = duration ? Math.min(100, (time / duration) * 100) : 0;
    timeEl.textContent = Site.formatTime(time);
    progressFill.style.width = percent + "%";
    progressEl.setAttribute("aria-valuenow", String(Math.round(percent)));
    progressEl.setAttribute(
      "aria-valuetext",
      Site.formatTime(time) + " / " + Site.formatTime(duration)
    );
  }

  function flushPendingSeek() {
    if (!pendingSeek) return;
    const task = pendingSeek;
    pendingSeek = null;
    audio.currentTime = task.time;
    lastTime = audio.currentTime;
    if (task.play) audio.play().catch(function () {});
  }

  function seekToSentence(index, autoplay) {
    if (!sentences.length) return;
    index = Math.max(0, Math.min(sentences.length - 1, index));
    const sentence = sentences[index];
    const time = Math.max(0, sentence.start || 0);
    setCurrent(index);

    if (audio.readyState >= 1) {
      audio.currentTime = time;
      lastTime = audio.currentTime;
      if (autoplay !== false) audio.play().catch(function () {});
    } else {
      // 元数据还没加载时直接设置 currentTime 会被忽略，先记下来等加载完成
      pendingSeek = { time: time, play: autoplay !== false };
      audio.load();
    }
  }

  function togglePlay() {
    if (audio.paused) {
      audio.play().catch(function () {});
    } else {
      audio.pause();
    }
  }

  function onTimeUpdate() {
    updateProgress();
    if (!sentences.length || pendingSeek) return;

    const time = audio.currentTime;
    const sentence = sentences[current];
    const playing = !audio.paused;

    // 先判断当前句是否刚刚播完，再同步高亮，避免相邻句边界上漏掉重复/暂停
    if (sentence && sentence.end > sentence.start && playing && !endHandled) {
      const crossed =
        lastTime < sentence.end - 0.03 &&
        time >= sentence.end - 0.03 &&
        time - lastTime < 2.5;

      if (crossed) {
        endHandled = true;
        if (repeatLoop) {
          audio.currentTime = sentence.start + 0.01;
          lastTime = audio.currentTime;
          return;
        }
        if (autonext) {
          if (current < sentences.length - 1) {
            audio.currentTime = sentences[current + 1].start + 0.01;
            setCurrent(current + 1);
            lastTime = audio.currentTime;
            return;
          }
          audio.pause();
          lastTime = time;
          return;
        }
        // 未开启「自动下一句」：播完当前句就停住
        audio.pause();
        if (time > sentence.end) audio.currentTime = sentence.end;
        lastTime = audio.currentTime;
        return;
      }
    }

    if (endHandled && time < sentence.end - 0.25) {
      endHandled = false;
    }

    // 仅在播放中同步高亮；暂停时（例如在句尾停住）不再顺延到下一句
    const index = indexAt(time);
    if (playing && index !== current) setCurrent(index);
    lastTime = time;
  }

  function normalizeWords(text) {
    return String(text)
      .toLowerCase()
      .replace(/[^a-z0-9'\s]/g, " ")
      .replace(/'/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .filter(Boolean);
  }

  function wordAccuracy(reference, typed) {
    const a = normalizeWords(reference);
    const b = normalizeWords(typed);
    if (!a.length) return 0;
    const dp = [];
    for (let i = 0; i <= a.length; i++) dp.push(new Array(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] =
          a[i - 1] === b[j - 1]
            ? dp[i - 1][j - 1] + 1
            : Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
    return Math.round((dp[a.length][b.length] / Math.max(a.length, b.length)) * 100);
  }

  function loadDictationSentence() {
    if (!sentences.length) return;
    input.value = dictationStore[current] || "";
    answerEl.textContent = "";
    answerEl.classList.remove("show");
    resultEl.textContent = "";
    resultEl.className = "dictation-result";
    input.placeholder = "第 " + (current + 1) + " 句：写下你听到的内容…";
  }

  function saveDictation() {
    try {
      localStorage.setItem(dictationKey, JSON.stringify(dictationStore));
    } catch (e) {
      /* localStorage 不可用时忽略 */
    }
  }

  function checkDictation() {
    const sentence = sentences[current];
    if (!sentence) return;
    if (!input.value.trim()) {
      resultEl.textContent = "先写点内容再检查";
      resultEl.className = "dictation-result bad";
      return;
    }
    const accuracy = wordAccuracy(sentence.en, input.value);
    resultEl.textContent = "正确率 " + accuracy + "%";
    resultEl.className = "dictation-result " + (accuracy >= 80 ? "ok" : "bad");
    answerEl.innerHTML = buildDiffHtml(sentence.en, input.value);
    answerEl.classList.add("show");
  }

  // 逐词对齐：漏写用等长下划线占位，拼错用浅粉高亮，多写用删除线
  function buildDiffHtml(reference, typed) {
    function tokens(text) {
      return String(text)
        .split(/\s+/)
        .filter(Boolean)
        .map(function (raw) {
          return { raw: raw, norm: normalizeWords(raw).join(" ") };
        });
    }

    // 字符级相似度（0-1）
    function similarity(a, b) {
      if (a === b) return 1;
      if (!a || !b) return 0;
      const dp = [];
      for (let i = 0; i <= a.length; i++) dp.push(new Array(b.length + 1).fill(0));
      for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
          dp[i][j] =
            a[i - 1] === b[j - 1]
              ? dp[i - 1][j - 1] + 1
              : Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
      }
      return dp[a.length][b.length] / Math.max(a.length, b.length);
    }

    const ref = tokens(reference);
    const typedTokens = tokens(typed);
    const m = ref.length;
    const n = typedTokens.length;

    // 编辑距离对齐：完全一致=0，近似拼写=替换，其余按漏写/多写处理
    const dp = [];
    const move = [];
    for (let i = 0; i <= m; i++) {
      dp.push(new Array(n + 1).fill(0));
      move.push(new Array(n + 1).fill(null));
    }
    for (let i = 1; i <= m; i++) {
      dp[i][0] = i;
      move[i][0] = "del";
    }
    for (let j = 1; j <= n; j++) {
      dp[0][j] = j;
      move[0][j] = "ins";
    }
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const rn = ref[i - 1].norm;
        const tn = typedTokens[j - 1].norm;
        const sim = similarity(rn, tn);
        let best = dp[i - 1][j] + 1;
        let bestMove = "del";
        if (dp[i][j - 1] + 1 < best) {
          best = dp[i][j - 1] + 1;
          bestMove = "ins";
        }
        // 两边都有词时优先视为拼写错误，不再用空白替代
        const cost = dp[i - 1][j - 1] + (rn === tn ? 0 : 1 - sim);
        if (cost <= best) {
          best = cost;
          bestMove = rn === tn ? "match" : "sub";
        }
        dp[i][j] = best;
        move[i][j] = bestMove;
      }
    }

    const ops = [];
    let i = m;
    let j = n;
    while (i > 0 || j > 0) {
      const mv = i === 0 ? "ins" : j === 0 ? "del" : move[i][j];
      if (mv === "match" || mv === "sub") {
        ops.push({
          type: mv,
          ref: ref[i - 1],
          typed: typedTokens[j - 1],
          sim: similarity(ref[i - 1].norm, typedTokens[j - 1].norm)
        });
        i--;
        j--;
      } else if (mv === "del") {
        ops.push({ type: "del", ref: ref[i - 1] });
        i--;
      } else {
        ops.push({ type: "ins", typed: typedTokens[j - 1] });
        j--;
      }
    }
    ops.reverse();

    // 连续的漏写/多写按「先漏写、再多写」排列，便于阅读
    const ordered = [];
    let gapDel = [];
    let gapIns = [];
    ops.forEach(function (op) {
      if (op.type === "del") gapDel.push(op);
      else if (op.type === "ins") gapIns.push(op);
      else {
        ordered.push.apply(ordered, gapDel);
        ordered.push.apply(ordered, gapIns);
        gapDel = [];
        gapIns = [];
        ordered.push(op);
      }
    });
    ordered.push.apply(ordered, gapDel);
    ordered.push.apply(ordered, gapIns);

    return ordered
      .map(function (op) {
        if (op.type === "match") return Site.escapeHtml(op.ref.raw);
        if (op.type === "sub") {
          // 相似度高视为拼写错误（浅粉），差别太大视为多写（删除线）
          if (op.sim >= 0.45) {
            return '<mark class="wrong">' + Site.escapeHtml(op.typed.raw) + "</mark>";
          }
          return '<span class="extra">' + Site.escapeHtml(op.typed.raw) + "</span>";
        }
        if (op.type === "del") {
          const letters = op.ref.raw.replace(/[^A-Za-z0-9]/g, "").length;
          return '<span class="blank">' + "_".repeat(Math.max(1, letters)) + "</span>";
        }
        return '<span class="extra">' + Site.escapeHtml(op.typed.raw) + "</span>";
      })
      .join(" ");
  }

  // 把「朗读题目」的音频段落并入字幕句序列：播到念题部分时也能逐句显示题目原文
  function mergeQuestionSentences(article) {
    const base = (article.sentences || []).slice();
    (article.questions || []).forEach(function (q) {
      if (q.qStart == null || q.qEnd == null) return;
      base.push({
        en: "Question " + q.n + ". " + q.stem,
        cn: q.stem_cn ? "第 " + q.n + " 题。" + q.stem_cn : "",
        start: q.qStart,
        end: q.qEnd
      });
    });
    base.sort(function (a, b) { return (a.start || 0) - (b.start || 0); });
    return base;
  }

  function init(data) {
    article = data;
    sentences = mergeQuestionSentences(article);
    dictationKey = "listening-dictation-v1:" + (article.id || "");
    try {
      dictationStore = JSON.parse(localStorage.getItem(dictationKey) || "{}") || {};
    } catch (e) {
      dictationStore = {};
    }
    if (!sentences.length) {
      fail("这篇文章还没有字幕数据。");
      return;
    }

    document.title = article.title + " - 精听练习";
    const category = Site.getCategory(article.categoryCode || String(article.id).split("/")[0]);
    const categoryName = category ? category.name : "真题";
    Site.setCrumbs([
      { text: "练听力", href: "listening.html" },
      { text: categoryName, href: "list.html?type=" + encodeURIComponent(String(article.id).split("/")[0]) },
      { text: article.label || article.title }
    ]);
    document.getElementById("mobile-title").textContent = article.title;
    document.getElementById("article-heading").textContent = article.title;
    if (article.duration) durationEl.textContent = article.duration;

    audio.src = article.audio;
    audio.load();
    audio.playbackRate = playbackSpeed;
    renderCaptions();
    setCurrent(0, false);
    updateProgress();
  }

  /* ---------- 事件绑定 ---------- */
  applySettings();

  playBtn.addEventListener("click", togglePlay);
  document.getElementById("prev").addEventListener("click", function () {
    seekToSentence(current - 1);
  });
  document.getElementById("next").addEventListener("click", function () {
    seekToSentence(current + 1);
  });

  audio.addEventListener("timeupdate", onTimeUpdate);
  audio.addEventListener("error", function () {
    if (!article) return;
    captionsEl.innerHTML =
      '<div class="empty-state"><strong>音频加载失败</strong>请检查音频文件是否存在或稍后重试。</div>';
  });
  audio.addEventListener("loadedmetadata", flushPendingSeek);
  audio.addEventListener("loadedmetadata", function () {
    durationEl.textContent = Site.formatTime(audio.duration);
    updateProgress();
  });
  audio.addEventListener("play", function () {
    playBtn.textContent = "❚❚";
    playBtn.setAttribute("aria-label", "暂停");
  });
  audio.addEventListener("pause", function () {
    playBtn.textContent = "▶";
    playBtn.setAttribute("aria-label", "播放");
  });

  captionsEl.addEventListener("click", function (event) {
    const item = event.target.closest(".sentence");
    if (!item) return;
    seekToSentence(Number(item.dataset.index));
  });

  progressEl.addEventListener("keydown", function (event) {
    const step = 5;
    let seeked = false;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + step);
      seeked = true;
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      audio.currentTime = Math.max(0, audio.currentTime - step);
      seeked = true;
    } else if (event.key === "Home") {
      event.preventDefault();
      audio.currentTime = 0;
      seeked = true;
    } else if (event.key === "End") {
      event.preventDefault();
      audio.currentTime = Math.max(0, (audio.duration || 0) - 0.1);
      seeked = true;
    }
    if (seeked) {
      lastTime = audio.currentTime;
      setCurrent(indexAt(audio.currentTime));
    }
  });

  progressEl.addEventListener("click", function (event) {
    if (!audio.duration) return;
    const rect = progressEl.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * audio.duration;
    lastTime = audio.currentTime;
    setCurrent(indexAt(audio.currentTime));
  });

  toggleEn.addEventListener("change", function () {
    document.body.classList.toggle("hide-en", !toggleEn.checked);
    saveSettings();
  });
  toggleCn.addEventListener("change", function () {
    document.body.classList.toggle("show-translation", toggleCn.checked);
    saveSettings();
  });
  toggleDictation.addEventListener("change", function () {
    document.body.classList.toggle("dictation", toggleDictation.checked);
    if (toggleDictation.checked) loadDictationSentence();
  });
  toggleAutonext.addEventListener("change", function () {
    autonext = toggleAutonext.checked;
    // 与「循环当前句」互斥
    if (autonext && toggleRepeat.checked) {
      toggleRepeat.checked = false;
      repeatLoop = false;
    }
    saveSettings();
  });
  toggleRepeat.addEventListener("change", function () {
    repeatLoop = toggleRepeat.checked;
    // 与「自动下一句」互斥
    if (repeatLoop && toggleAutonext.checked) {
      toggleAutonext.checked = false;
      autonext = false;
    }
    saveSettings();
    // 暂停状态下开启循环：立即从当前句开头重新播放
    if (repeatLoop && audio.paused) seekToSentence(current);
  });
  selectFont.addEventListener("change", function () {
    document.body.style.setProperty("--caption-size", selectFont.value);
    saveSettings();
  });

  document.getElementById("check-dictation").addEventListener("click", checkDictation);
  input.addEventListener("input", function () {
    if (!dictationKey) return;
    if (input.value) {
      dictationStore[current] = input.value;
    } else {
      delete dictationStore[current];
    }
    saveDictation();
  });
  document.getElementById("reveal-dictation").addEventListener("click", function () {
    const sentence = sentences[current];
    if (!sentence) return;
    // 只显示原句答案
    answerEl.textContent = sentence.en;
    answerEl.classList.add("show");
  });
  document.getElementById("replay-dictation").addEventListener("click", function () {
    seekToSentence(current);
  });

  const shortcutModal = document.getElementById("shortcut-modal");
  const shortcutClose = document.getElementById("shortcut-close");
  const shortcutOpen = document.getElementById("show-shortcuts");
  shortcutOpen.addEventListener("click", function () {
    shortcutModal.classList.add("show");
    shortcutClose.focus();
  });
  shortcutClose.addEventListener("click", function () {
    shortcutModal.classList.remove("show");
    shortcutOpen.focus();
  });
  shortcutModal.addEventListener("click", function (e) {
    if (e.target === shortcutModal) {
      shortcutModal.classList.remove("show");
      shortcutOpen.focus();
    }
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && shortcutModal.classList.contains("show")) {
      shortcutModal.classList.remove("show");
      shortcutOpen.focus();
    }
  });

  function setSpeed(value) {
    playbackSpeed = value;
    audio.playbackRate = value;
    speedBadge.textContent = "x" + value;
    saveSettings();
  }

  function cycleSpeed() {
    const index = SPEEDS.indexOf(playbackSpeed);
    setSpeed(SPEEDS[(index + 1) % SPEEDS.length]);
  }

  function isTextEntryTarget(target) {
    const tag = (target.tagName || "").toLowerCase();
    if (tag === "textarea" || target.isContentEditable) return true;
    if (tag === "input") {
      const type = (target.type || "text").toLowerCase();
      return ["text", "search", "email", "password", "url", "tel", "number"].indexOf(type) >= 0;
    }
    return false;
  }

  document.addEventListener("keydown", function (event) {
    const tag = (event.target.tagName || "").toLowerCase();
    const isTextField =
      tag === "textarea" ||
      tag === "select" ||
      (tag === "input" && ["checkbox", "radio", "button", "submit"].indexOf(event.target.type) < 0);

    if (event.key === "Tab") {
      if (isTextField) return;
      // 快捷键弹窗打开时保留 Tab 的原生焦点切换
      if (shortcutModal.classList.contains("show")) return;
      event.preventDefault();
      cycleSpeed();
      return;
    }
    // 空格只控制播放/暂停：即使焦点停在开关、按钮或下拉框上也不触发它们
    if (event.code === "Space") {
      if (isTextEntryTarget(event.target)) return;
      event.preventDefault();
      if (!event.repeat) togglePlay();
      return;
    }
    // Ctrl + D 切换听写模式（输入框内同样生效）
    if ((event.ctrlKey || event.metaKey) && (event.key === "d" || event.key === "D")) {
      event.preventDefault();
      if (!event.repeat) toggleDictation.click();
      return;
    }
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (event.target.id === "progress") return;

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      seekToSentence(current - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      seekToSentence(current + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      toggleEn.checked = !toggleEn.checked;
      toggleEn.dispatchEvent(new Event("change"));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      toggleCn.checked = !toggleCn.checked;
      toggleCn.dispatchEvent(new Event("change"));
    } else if (event.key === "a" || event.key === "A") {
      toggleAutonext.checked = !toggleAutonext.checked;
      toggleAutonext.dispatchEvent(new Event("change"));
    } else if (["x", "X", "l", "L", "m", "M", "s", "S"].indexOf(event.key) >= 0) {
      const map = { x: "3.5rem", l: "2.5rem", m: "1.75rem", s: "1rem" };
      selectFont.value = map[event.key.toLowerCase()];
      selectFont.dispatchEvent(new Event("change"));
    }
  });

  // 阻止空格在开关、按钮上触发原生激活（空格固定用于播放 / 暂停）
  document.addEventListener("keyup", function (event) {
    if (event.code !== "Space" || isTextEntryTarget(event.target)) return;
    event.preventDefault();
  });

  // 单独按 Shift 重播当前句；Shift 作为组合键时不触发
  let shiftCombo = false;
  document.addEventListener("keydown", function (event) {
    if (event.key === "Shift") shiftCombo = false;
    else if (event.shiftKey) shiftCombo = true;
  });
  document.addEventListener("keyup", function (event) {
    if (event.key !== "Shift") return;
    const tag = (event.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (event.target.id === "progress") return;
    if (!shiftCombo) seekToSentence(current);
    shiftCombo = false;
  });

  // Ctrl 单独按下时切换「循环当前句」，避免与 Ctrl+C 等组合键冲突
  let ctrlCombo = false;
  document.addEventListener("keydown", function (event) {
    if (event.key === "Control") {
      ctrlCombo = false;
    } else if (event.ctrlKey) {
      ctrlCombo = true;
    }
  });
  document.addEventListener("keyup", function (event) {
    if (event.key !== "Control") return;
    const tag = (event.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (ctrlCombo) {
      ctrlCombo = false;
      return;
    }
    toggleRepeat.checked = !toggleRepeat.checked;
    toggleRepeat.dispatchEvent(new Event("change"));
  });

  /* ---------- 加载文章数据 ---------- */
  let articleId = Site.param("article");
  if (!articleId) {
    const groups = (window.CATALOG && window.CATALOG.articles) || {};
    const codes = Object.keys(groups);
    for (let i = 0; i < codes.length; i++) {
      if (groups[codes[i]] && groups[codes[i]].length) {
        articleId = groups[codes[i]][0].id;
        break;
      }
    }
  }
  if (!articleId) {
    fail("暂无内容，请从真题列表进入。");
    return;
  }
  if (!Site.getArticle(articleId)) {
    fail("没有找到这篇文章，请返回列表重新选择。");
    return;
  }

  const slug = articleId.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "");
  const script = document.createElement("script");
  script.src = "data/articles/" + slug + ".js";
  script.onload = function () {
    const data = window.ARTICLES && window.ARTICLES[articleId];
    if (!data) {
      fail("文章数据文件格式不正确。");
      return;
    }
    init(data);
  };
  script.onerror = function () {
    fail("找不到文章数据文件 data/articles/" + slug + ".js");
  };
  document.head.appendChild(script);
})();
