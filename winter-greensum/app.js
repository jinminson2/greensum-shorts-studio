/* 갤러리 · 탭 · 크게 보기 — 외부 라이브러리 없음 */
(function () {
  "use strict";

  var lb = document.getElementById("lb");
  var lbTrack = lb ? lb.querySelector(".lb-track") : null;
  var lbCount = lb ? lb.querySelector(".lb-count") : null;
  var lbHint = lb ? lb.querySelector(".lb-hint") : null;
  var sheet = document.getElementById("tsn");
  var lbFiles = [];
  var lbIndex = 0;
  var lbRatio = 1.25;

  function el(tag, cls) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    return n;
  }

  /* ── lightbox ─────────────────────────── */
  function paintLb() {
    if (!lbTrack) return;
    lbTrack.innerHTML = "";
    for (var i = 0; i < lbFiles.length; i++) {
      var fig = el("figure");
      var img = el("img");
      img.src = lbFiles[i];
      img.alt = "안내 이미지 " + (i + 1);
      img.decoding = "async";
      fig.appendChild(img);
      lbTrack.appendChild(fig);
    }
    if (lbCount) lbCount.innerHTML = "<b>1</b> / " + lbFiles.length;
  }

  function lbGo(i, smooth) {
    if (!lbTrack) return;
    var w = lbTrack.clientWidth;
    lbIndex = Math.max(0, Math.min(lbFiles.length - 1, i));
    if (smooth && lbTrack.scrollTo) {
      lbTrack.scrollTo({ left: w * lbIndex, behavior: "smooth" });
    } else {
      lbTrack.scrollLeft = w * lbIndex;
    }
    if (lbCount) lbCount.innerHTML = "<b>" + (lbIndex + 1) + "</b> / " + lbFiles.length;
  }

  function openLb(files, index, ratio) {
    if (!lb || !files.length) return;
    lbFiles = files;
    lbRatio = ratio || 1.25;
    paintLb();
    if (lbHint) lbHint.textContent = files.length > 1 ? "좌우로 넘겨 보세요" : "닫기를 누르면 돌아갑니다";
    lb.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(function () {
      lbGo(index, false);
    });
  }

  function closeLb() {
    if (!lb) return;
    lb.hidden = true;
    document.body.style.overflow = sheet && !sheet.hidden ? "hidden" : "";
  }

  if (lb) {
    lb.querySelector(".lb-close").addEventListener("click", closeLb);
    lb.addEventListener("click", function (e) {
      if (e.target === lb) closeLb();
    });
    lbTrack.addEventListener(
      "scroll",
      function () {
        var w = lbTrack.clientWidth;
        var i = Math.round(lbTrack.scrollLeft / w);
        if (i !== lbIndex && i >= 0 && i < lbFiles.length) {
          lbIndex = i;
          if (lbCount) lbCount.innerHTML = "<b>" + (i + 1) + "</b> / " + lbFiles.length;
        }
      },
      { passive: true }
    );
    document.addEventListener("keydown", function (e) {
      if (lb.hidden) return;
      if (e.key === "Escape") closeLb();
      if (e.key === "ArrowRight") lbGo(lbIndex + 1, true);
      if (e.key === "ArrowLeft") lbGo(lbIndex - 1, true);
    });
  }

  /* ── 2027 수시합격 배너 확대 ───────────── */
  var pz = document.getElementById("pz");
  var pzBtn = document.querySelector("[data-pz]");
  if (pz && pzBtn) {
    var pzScroll = document.getElementById("pz-scroll");
    var pzImg = pz.querySelector(".pz-img");
    var pzCloseBtn = pz.querySelector(".pz-close");
    var pzSrc = pzBtn.getAttribute("data-pz") || "";
    var pzLast = null;

    function pzFit() {
      if (!pzImg || !pzImg.naturalWidth) return;
      var ratio = pzImg.naturalWidth / pzImg.naturalHeight;
      var w = Math.round((pzScroll.clientHeight - 4) * ratio);
      if (w > pzImg.naturalWidth) w = pzImg.naturalWidth;
      if (w < pzScroll.clientWidth) w = pzScroll.clientWidth;
      pzImg.style.width = w + "px";
    }

    function openPz() {
      if (!pzSrc) return;
      pzLast = document.activeElement;
      if (pzImg.getAttribute("src") !== pzSrc) pzImg.src = pzSrc;
      pz.hidden = false;
      document.body.style.overflow = "hidden";
      requestAnimationFrame(function () {
        pzFit();
        pzScroll.scrollLeft = 0;
      });
      if (pzCloseBtn) pzCloseBtn.focus({ preventScroll: true });
    }

    function closePz() {
      if (pz.hidden) return;
      pz.hidden = true;
      document.body.style.overflow = sheet && !sheet.hidden ? "hidden" : "";
      if (pzLast && pzLast.focus) pzLast.focus({ preventScroll: true });
    }

    pzBtn.addEventListener("click", openPz);
    if (pzCloseBtn) pzCloseBtn.addEventListener("click", closePz);
    pzImg.addEventListener("load", function () {
      if (!pz.hidden) pzFit();
    });
    pzScroll.addEventListener(
      "wheel",
      function (e) {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        if (pzScroll.scrollHeight > pzScroll.clientHeight + 1) return;
        pzScroll.scrollLeft += e.deltaY;
        e.preventDefault();
      },
      { passive: false }
    );
    window.addEventListener("resize", function () {
      if (!pz.hidden) pzFit();
    });
    document.addEventListener("keydown", function (e) {
      if (pz.hidden) return;
      if (e.key === "Escape") closePz();
    });
  }

  /* ── galleries ────────────────────────── */
  var viewers = [].slice.call(document.querySelectorAll("[data-gallery]"));

  viewers.forEach(function (viewer) {
    var files = (viewer.getAttribute("data-files") || "")
      .split(",")
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
    if (!files.length) return;

    var ratio = parseFloat(viewer.getAttribute("data-ratio") || "1.25");
    var track = viewer.querySelector(".track");
    var dots = viewer.querySelector(".dots");
    var count = viewer.querySelector(".count");
    var stack = viewer.querySelector(".stack");
    var allBtn = viewer.querySelector("[data-all]");
    var frame = viewer.querySelector(".frame");
    var ctrl = viewer.querySelector(".ctrl");
    var slides = [];

    files.forEach(function (src, i) {
      var fig = el("figure", "slide");
      var img = el("img");
      img.src = src;
      img.width = 1000;
      img.height = Math.round(1000 * ratio);
      img.alt = "안내 이미지 " + (i + 1);
      img.decoding = "async";
      if (i > 0) img.loading = "lazy";
      fig.appendChild(img);
      track.appendChild(fig);
      slides.push(fig);

      fig.addEventListener("click", function () {
        openLb(files, i, ratio);
      });

      if (dots) {
        var d = el("i");
        if (i === 0) d.className = "on";
        dots.appendChild(d);
      }
    });

    function setIndex(i) {
      if (count) count.innerHTML = "<b>" + (i + 1) + "</b> / " + files.length;
      if (dots) {
        var kids = dots.children;
        for (var k = 0; k < kids.length; k++) {
          kids[k].className = k === i ? "on" : "";
        }
      }
    }

    var raf = 0;
    track.addEventListener(
      "scroll",
      function () {
        if (raf) return;
        raf = requestAnimationFrame(function () {
          raf = 0;
          var w = track.clientWidth || 1;
          setIndex(Math.max(0, Math.min(files.length - 1, Math.round(track.scrollLeft / w))));
        });
      },
      { passive: true }
    );

    function go(i, smooth) {
      var w = track.clientWidth;
      i = Math.max(0, Math.min(files.length - 1, i));
      if (smooth && track.scrollTo) track.scrollTo({ left: w * i, behavior: "smooth" });
      else track.scrollLeft = w * i;
      setIndex(i);
    }

    var prev = viewer.querySelector("[data-prev]");
    var next = viewer.querySelector("[data-next]");
    if (prev)
      prev.addEventListener("click", function () {
        go(Math.round(track.scrollLeft / (track.clientWidth || 1)) - 1, true);
      });
    if (next)
      next.addEventListener("click", function () {
        go(Math.round(track.scrollLeft / (track.clientWidth || 1)) + 1, true);
      });

    if (dots) {
      dots.addEventListener("click", function (e) {
        var i = [].indexOf.call(dots.children, e.target);
        if (i >= 0) go(i, true);
      });
    }

    if (allBtn && stack) {
      var built = false;
      allBtn.addEventListener("click", function () {
        var open = stack.hidden;
        if (open && !built) {
          files.forEach(function (src, i) {
            var img = el("img");
            img.src = src;
            img.width = 1000;
            img.height = Math.round(1000 * ratio);
            img.alt = "안내 이미지 " + (i + 1);
            img.loading = "lazy";
            img.decoding = "async";
            img.addEventListener("click", function () {
              openLb(files, i, ratio);
            });
            stack.appendChild(img);
          });
          built = true;
        }
        stack.hidden = !open;
        frame.style.display = open ? "none" : "";
        ctrl.style.display = open ? "none" : "";
        dots.style.display = open ? "none" : "";
        allBtn.textContent = open ? "한 장씩 크게 보기" : "전체 이미지 한눈에 보기";
      });
    }

    window.addEventListener("resize", function () {
      go(Math.round(track.scrollLeft / (track.clientWidth || 1)), false);
    });
  });

  /* ── 카드 목록 (애니섬) ───────────────── */
  [].slice.call(document.querySelectorAll("[data-cards]")).forEach(function (box) {
    var files = (box.getAttribute("data-files") || "")
      .split(",")
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
    var ratio = parseFloat(box.getAttribute("data-ratio") || "1.3333");
    var imgs = [].slice.call(box.querySelectorAll("img"));
    imgs.forEach(function (img, i) {
      if (!img.getAttribute("width")) {
        img.width = 1000;
        img.height = Math.round(1000 * ratio);
      }
      img.decoding = "async";
      if (i > 0) img.loading = "lazy";
      img.addEventListener("click", function () {
        openLb(files, i, ratio);
      });
    });
  });

  /* ── 탭 (그린섬) ──────────────────────── */
  var tabs = [].slice.call(document.querySelectorAll(".tab[data-tab]"));
  if (tabs.length) {
    var bar = document.querySelector(".tabs");

    function select(n, scroll) {
      tabs.forEach(function (t) {
        var on = t.getAttribute("data-tab") === String(n);
        t.classList.toggle("is-on", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
        var p = document.getElementById("panel-" + t.getAttribute("data-tab"));
        if (p) p.hidden = !on;
      });
      if (scroll && bar) {
        var top = bar.getBoundingClientRect().top + window.pageYOffset;
        if (window.pageYOffset > top + 4) window.scrollTo({ top: top, behavior: "smooth" });
      }
    }

    tabs.forEach(function (t) {
      t.addEventListener("click", function () {
        var n = t.getAttribute("data-tab");
        select(n, true);
        if (history.replaceState) history.replaceState(null, "", "#" + n);
      });
    });

    var hash = (location.hash || "").replace("#", "");
    if (hash && document.getElementById("panel-" + hash)) select(hash, false);
  }

  /* ── 교습비 · 납부 안내 ──────────────── */
  if (sheet) {
    var tsnBody = sheet.querySelector(".tsn-body");
    var tTabs = [].slice.call(sheet.querySelectorAll("[data-tsn-tab]"));
    var tPanels = [].slice.call(sheet.querySelectorAll("[data-tsn-panel]"));
    var lastFocus = null;

    function tsnSelect(key) {
      var known = false;
      tPanels.forEach(function (p) {
        if (p.getAttribute("data-tsn-panel") === key) known = true;
      });
      if (!known && tPanels.length) key = tPanels[0].getAttribute("data-tsn-panel");

      tTabs.forEach(function (t) {
        var on = t.getAttribute("data-tsn-tab") === key;
        t.classList.toggle("is-on", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
      });
      tPanels.forEach(function (p) {
        p.hidden = p.getAttribute("data-tsn-panel") !== key;
      });
      if (tsnBody) tsnBody.scrollTop = 0;
    }

    function openSheet(key) {
      lastFocus = document.activeElement;
      if (key) tsnSelect(key);
      sheet.hidden = false;
      document.body.style.overflow = "hidden";
      var close = sheet.querySelector(".tsn-close");
      if (close) close.focus({ preventScroll: true });
      if (pz && !pz.hidden) {
        pz.hidden = true;
        document.body.style.overflow = "hidden";
      }
    }

    function closeSheet() {
      sheet.hidden = true;
      document.body.style.overflow = "";
      if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    }

    [].slice.call(document.querySelectorAll("[data-tuition]")).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.getAttribute("data-tuition");
        openSheet(key && key !== "all" ? key : "");
      });
    });

    tTabs.forEach(function (t) {
      t.addEventListener("click", function () {
        tsnSelect(t.getAttribute("data-tsn-tab"));
      });
    });

    var tsnClose = sheet.querySelector(".tsn-close");
    if (tsnClose) tsnClose.addEventListener("click", closeSheet);

    document.addEventListener("keydown", function (e) {
      if (sheet.hidden) return;
      if (lb && !lb.hidden) return;
      if (e.key === "Escape") closeSheet();
    });

    /* 원본 안내문 크게 보기 */
    [].slice.call(sheet.querySelectorAll("[data-zoom]")).forEach(function (img) {
      img.addEventListener("click", function () {
        var w = parseFloat(img.getAttribute("width")) || 1000;
        var h = parseFloat(img.getAttribute("height")) || 1000;
        openLb([img.currentSrc || img.src], 0, h / w);
      });
    });

    /* 계좌번호 복사 */
    [].slice.call(sheet.querySelectorAll("[data-copy]")).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var text = btn.getAttribute("data-copy") || "";
        var plain = text.replace(/[^0-9]/g, "");

        function done() {
          btn.textContent = "복사됨";
          btn.classList.add("is-done");
          setTimeout(function () {
            btn.textContent = "계좌 복사";
            btn.classList.remove("is-done");
          }, 1800);
        }

        function legacy() {
          var ta = document.createElement("textarea");
          ta.value = text;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.top = "-1000px";
          document.body.appendChild(ta);
          ta.select();
          var ok = false;
          try {
            ok = document.execCommand("copy");
          } catch (err) {
            ok = false;
          }
          document.body.removeChild(ta);
          if (ok) done();
        }

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(plain).then(done, legacy);
        } else {
          legacy();
        }
      });
    });
  }
})();
