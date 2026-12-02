/* AlfyAI mockup: chat pieces. Page behaviour; the kit supplies menus, layers, toasts and the composer. */
(function () {
	"use strict";
	var doc = document;

	function $(s, r) { return (r || doc).querySelector(s); }
	function $$(s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); }
	function log(m) { if (window.kitLog) window.kitLog(m); }
	function toast(o) { return window.kitToast ? window.kitToast(o) : null; }
	function ic(name, size, stroke) { return window.icon ? window.icon(name, size || 16, stroke || 2) : ""; }
	function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
	function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
	function visible(el) { return !!(el && el.getClientRects().length); }
	function scrollBottom(root) { var t = $(".thread", root); if (t) t.scrollTop = t.scrollHeight; }
	function scrollAll() { $$(".thread").forEach(function (t) { t.scrollTop = t.scrollHeight; }); }
	function ib(label, name) { return '<button type="button" class="btn-icon-bare" aria-label="' + label + '">' + ic(name, 16, 2) + "</button>"; }
	function fire(el, type) { el.dispatchEvent(new Event(type, { bubbles: true })); }

	/* ---- Stop: while a reply streams, Send becomes the kit's Stop (.composer-send.is-stop) ---- */
	function setBusy(root, on, onStop) {
		var send = $(".composer-send", root);
		if (!send) return;
		if (on) {
			if (!send.classList.contains("is-stop")) send.__keep = { html: send.innerHTML, label: send.getAttribute("aria-label") };
			send.classList.add("is-stop");
			send.setAttribute("aria-label", "Stop");
			send.disabled = false;
			send.innerHTML = ic("square", 14, 2.5);
			root.__onStop = onStop || null;
		} else if (send.classList.contains("is-stop")) {
			var k = send.__keep || {};
			send.classList.remove("is-stop");
			send.setAttribute("aria-label", k.label || "Send message");
			send.innerHTML = k.html || ic("send", 18, 2);
			var f = $(".composer-input", root);
			send.disabled = !(f && f.value.trim());
			root.__onStop = null;
		}
	}
	doc.addEventListener("click", function (e) {
		var s = e.target.closest && e.target.closest(".composer-send.is-stop");
		if (!s) return;
		e.stopPropagation(); // the kit must not read this click as Send
		var root = s.closest("[data-err-root], [data-pop-chat]");
		if (!root) return;
		var fn = root.__onStop;
		root.__tok = (root.__tok || 0) + 1; // any reply still being "written" gives up
		setBusy(root, false);
		if (fn) fn();
		log("Stop: the reply was stopped");
	}, true);
	doc.addEventListener("input", function (e) {
		var f = e.target;
		if (!f.matches || !f.matches(".composer-input")) return;
		var s = $(".composer-send.is-stop", f.closest(".composer"));
		if (s) s.disabled = false; // typing must not disable Stop
	});
	function stoppedLine() { return '<div class="msg-meta">You stopped the reply.</div>'; }

	/* ============================================================ room used: the ring and its card */
	// The numbers are not in this file: build.mjs writes demo-data.mjs into <script id="chat-demo-data">.
	// The "How full" switch picks a level, then applyRoom() fills every hook the markup carries:
	//   .ctx-ring                                          data-level colours it, the arc's length is the share
	//   [data-room="pct|cost|last-reply|summed"]           a number as text
	//   [data-room-seg] [data-room-val] [data-room-row]    the meter, and the legend's values and rows
	//   [data-room-summed]                                 the "N earlier messages are summed up" line (hidden at 0)
	//   [data-show-at="high"]                              shown only at those levels
	var DEMO = JSON.parse($("#chat-demo-data").textContent);
	var ROOM = DEMO.room;
	var roomKey = "64";

	function applyRoom() {
		var s = ROOM.levels[roomKey];
		var tip = s.pct + "% of this chat's room used";
		var text = { pct: s.pct + "%", cost: s.cost, "last-reply": s.lastReply, summed: s.summed };

		$$(".ctx-ring").forEach(function (ring) {
			ring.setAttribute("data-level", s.level);
			ring.setAttribute("aria-label", tip);
			$(".ring-arc", ring).setAttribute("stroke-dasharray", s.pct + " 100");
			$(".ring-tip", ring).textContent = tip;
		});
		$$("[data-room]").forEach(function (el) {
			var key = el.getAttribute("data-room");
			if (key in text) el.textContent = String(text[key]);
		});

		// the meter and its legend (a part with a share of 0 leaves the bar and the list)
		ROOM.parts.forEach(function (part) {
			var share = s.parts[part.id] || 0;
			$$('[data-room-seg="' + part.id + '"]').forEach(function (seg) {
				seg.style.setProperty("--w", share + "%");
				seg.hidden = share === 0;
			});
			$$('[data-room-val="' + part.id + '"]').forEach(function (val) { val.textContent = share + "%"; });
			$$('[data-room-row="' + part.id + '"]').forEach(function (row) { row.hidden = share === 0; });
		});
		$$("[data-room-summed]").forEach(function (el) { el.hidden = !s.summed; });
		$$("[data-show-at]").forEach(function (el) {
			el.hidden = el.getAttribute("data-show-at").split(" ").indexOf(s.level) < 0;
		});
	}

	/* ============================================================ error: when a reply fails */
	var errCase = "1";
	var SEED_TEXT = "Now turn that into a short note for the board.";
	var REPLY_OK = "Here's a short note for the board: Q3 closed at $4.1M, up 12% on Q2, with enterprise leading the growth. We expect about $4.6M in Q4, depending on two renewals closing.";
	var REPLY_CUT = "Here's a short note for the board: Q3 closed at $4.1M, up 12% on Q2. Enterprise led the growth, and the analytics add-on now attaches to about 40% of new";

	// the kit's typing dots; `thinking()` is the dots as a reply's placeholder, `dots()` the dots inside an existing reply
	function dots() { return '<span class="dots" role="status" aria-label="Alfy is thinking"><span></span><span></span><span></span></span>'; }
	function thinking() { return '<div class="msg-assistant">' + dots() + "</div>"; }
	// in the failure demo a message keeps its parts close (the kit's msg--tight)
	function slotHTML(inner) { return '<div class="msg msg--tight" data-slot>' + inner + "</div>"; }
	function userHTML(text, queued, tight) {
		var tail = queued
			? '<div class="msg-meta" data-queued>' + ic("clock", 14, 2) + "<span>Waiting to send</span></div>"
			: '<div class="msg-actions"><span class="msg-time">15:09</span>' + ib("Edit message", "pencil") + ib("Copy", "copy") + "</div>";
		return '<div class="msg msg--user' + (tight ? " msg--tight" : "") + '"><div class="msg-user">' + esc(text) + "</div>" + tail + "</div>";
	}
	function actionsHTML() { return '<div class="msg-actions">' + ib("Message details", "info") + ib("Regenerate", "refresh-cw") + ib("Copy", "copy") + "</div>"; }
	function replyHTML(text) { return '<div class="msg-assistant"><p>' + text + "</p></div>" + actionsHTML(); }
	function btn(act, cls, label) { return '<button type="button" class="' + cls + '" data-err-act="' + act + '">' + label + "</button>"; }
	function noticeHTML(kase) {
		var tone = "notice notice--error";
		var icon = "circle-alert";
		var text;
		var acts = "";
		var dismiss = true;
		var role = "alert";
		if (kase === "1") {
			text = "Alfy didn't answer in time. Try again, or pick a faster model.";
			acts = btn("retry", "btn-secondary", "Try again") + btn("edit", "btn-secondary", "Edit message");
		} else if (kase === "2") {
			tone = "notice notice--warning";
			icon = "wifi-off";
			text = "You're offline. Your message is kept and will send when you're back.";
			dismiss = false;
			role = "status";
		} else {
			text = "The reply stopped before it was finished.";
			acts = btn("retry", "btn-secondary", "Try again") + btn("keep", "btn-secondary", "Keep what's there");
		}
		return (
			'<div class="' + tone + '" role="' + role + '" data-live><span class="notice-icon">' + ic(icon, 16, 2) + '</span><div class="notice-body"><p class="notice-text">' + text + "</p>" +
			(acts ? '<div class="notice-actions">' + acts + "</div>" : "") +
			"</div>" +
			(dismiss ? '<button type="button" class="btn-icon-bare btn-sm notice-close" aria-label="Dismiss" data-err-act="dismiss">' + ic("x", 14, 2) + "</button>" : "") +
			"</div>"
		);
	}
	function lastSlot(turn) { var s = $$("[data-slot]", turn); return s[s.length - 1]; }
	function netWait(ms) {
		return new Promise(function (res) {
			var t = setTimeout(done, ms);
			function done() { clearTimeout(t); doc.removeEventListener("pg:net-back", done); res(); }
			doc.addEventListener("pg:net-back", done);
		});
	}
	function errSeed(root) {
		var tok = (root.__tok = (root.__tok || 0) + 1);
		setBusy(root, false);
		var turn = $("[data-err-turn]", root);
		if (errCase === "2") {
			turn.innerHTML = userHTML(SEED_TEXT, true, true) + slotHTML(noticeHTML("2"));
			offlineFlow(root, tok);
		} else if (errCase === "3") {
			turn.innerHTML = userHTML(SEED_TEXT, false, true) + slotHTML('<div class="msg-assistant"><p class="is-cut">' + REPLY_CUT + "</p></div>" + noticeHTML("3"));
		} else {
			turn.innerHTML = userHTML(SEED_TEXT, false, true) + slotHTML(noticeHTML("1"));
		}
		scrollBottom(root);
	}
	async function offlineFlow(root, tok) {
		await netWait(5000);
		if (root.__tok !== tok) return;
		var turn = $("[data-err-turn]", root);
		var slot = lastSlot(turn);
		var q = $("[data-queued]", turn);
		if (q) q.innerHTML = ic("check", 14, 2) + "<span>Sent</span>";
		slot.innerHTML = thinking();
		setBusy(root, true, function () { slot.innerHTML = stoppedLine(); });
		log("Back online: the kept message was sent");
		await sleep(1400);
		if (root.__tok !== tok) return;
		slot.innerHTML = replyHTML(REPLY_OK);
		setBusy(root, false);
		scrollBottom(root);
	}
	async function errSend(root, text) {
		var tok = (root.__tok = (root.__tok || 0) + 1);
		var turn = $("[data-err-turn]", root);
		$$(".notice[data-live]", turn).forEach(function (n) { n.remove(); });
		var kase = errCase;
		turn.insertAdjacentHTML("beforeend", userHTML(text, kase === "2", true) + slotHTML(kase === "2" ? noticeHTML("2") : thinking()));
		scrollBottom(root);
		log("Sent in the failure demo: " + text);
		if (kase === "2") return offlineFlow(root, tok);
		var slot = lastSlot(turn);
		setBusy(root, true, function () { slot.innerHTML = stoppedLine(); });
		await sleep(1600);
		if (root.__tok !== tok) return;
		slot.innerHTML = kase === "1" ? noticeHTML("1") : '<div class="msg-assistant"><p class="is-cut">' + REPLY_CUT + "</p></div>" + noticeHTML("3");
		setBusy(root, false);
		scrollBottom(root);
		log("The reply failed (case " + kase + ")");
	}
	doc.addEventListener("click", function (e) {
		var b = e.target.closest && e.target.closest("[data-err-act]");
		if (!b) return;
		var root = b.closest("[data-err-root]");
		if (!root) return;
		var act = b.getAttribute("data-err-act");
		var turn = $("[data-err-turn]", root);
		var slot = lastSlot(turn);
		var tok = (root.__tok = (root.__tok || 0) + 1);
		if (act === "retry") {
			slot.innerHTML = thinking();
			setBusy(root, true, function () { slot.innerHTML = stoppedLine(); });
			log("Try again");
			sleep(1400).then(function () {
				if (root.__tok !== tok) return;
				slot.innerHTML = replyHTML(REPLY_OK);
				setBusy(root, false);
				scrollBottom(root);
				log("The retry worked");
			});
		} else if (act === "edit") {
			var users = $$(".msg-user", turn);
			var text = users.length ? users[users.length - 1].textContent : "";
			turn.innerHTML = "";
			var f = $(".composer-input", root);
			f.value = text;
			fire(f, "input");
			f.focus();
			log("Edit message: the text is back in the composer");
		} else if (act === "keep") {
			var n = $(".notice", slot);
			if (n) n.remove();
			slot.insertAdjacentHTML("beforeend", actionsHTML());
			log("Kept what was written");
		} else if (act === "dismiss") {
			var n2 = b.closest(".notice");
			if (n2) n2.remove();
			log("Dismissed the notice");
		}
	});

	/* ============================================================ model guide */
	var modelNow = DEMO.currentModel;
	// The trigger and the + menu's Model row show the chosen model's icon: a copy of the icon from its guide row
	// (the image, or the first letter when the model has none), so the markup is the one build.mjs wrote.
	function applyModelIcons() {
		var row = $('.model-row[data-model="' + modelNow + '"]');
		var icon = row && $(".model-icon", row);
		$$("[data-model-icon-slot]").forEach(function (slot) {
			slot.textContent = "";
			if (icon) slot.appendChild(icon.cloneNode(true));
		});
	}
	function applyModel() {
		applyModelIcons();
		$$(".model-chip .btn-label").forEach(function (el) { el.textContent = modelNow; });
		$$(".model-chip").forEach(function (b) { b.setAttribute("aria-label", "Model: " + modelNow + ". Change model"); });
		$$("[data-model-hint]").forEach(function (el) { el.textContent = modelNow; });
		$$(".model-row").forEach(function (r) {
			var name = r.getAttribute("data-model");
			var cur = name === modelNow;
			$(".pill", r).hidden = !cur;
			var u = $("[data-use]", r);
			u.disabled = cur;
			u.setAttribute("aria-label", cur ? name + " is in use" : "Use " + name);
		});
	}
	doc.addEventListener("click", function (e) {
		var b = e.target.closest && e.target.closest("[data-use]");
		if (!b || b.disabled) return;
		var r = b.closest(".model-row");
		modelNow = r.getAttribute("data-model");
		applyModel();
		var layer = b.closest(".layer");
		if (layer && window.kitClose) window.kitClose(layer.id);
		log("Model: " + modelNow);
		toast({ text: "Using " + modelNow + " for this chat", type: "info", duration: 3000, in: b });
	});

	/* ============================================================ drop */
	var DEMO_FILES = [{ name: "q3-board-summary.md", size: 4300 }, { name: "revenue-by-segment.csv", size: 18200 }, { name: "balatoni-koltsegvetes.csv", size: 8200 }];
	var demoIx = 0;
	function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
	function chipHTML(name, size) {
		return '<span class="chip chip--removable" data-file="' + esc(name) + '">' + ic("file-text", 14, 2) + '<span class="chip-label">' + esc(name) + '</span><span class="chip-meta">' + esc(size) + '</span><button type="button" class="chip-remove" aria-label="Remove ' + esc(name) + '">' + ic("x", 13, 2) + "</button></span>";
	}
	function addFiles(root, files) {
		var box = $(".composer-chips", root);
		files.forEach(function (f) { box.insertAdjacentHTML("beforeend", chipHTML(f.name, fmtSize(f.size))); });
		box.hidden = false;
		log("Attached " + files.map(function (f) { return f.name; }).join(", "));
	}
	function setDropRoot(r, on) {
		r.classList.toggle("is-dragging", on);
		var c = $(".composer", r);
		if (c) c.classList.toggle("is-drop", on);
	}
	function syncSim() {
		var on = $$("[data-drop-root]").some(function (r) { return r.classList.contains("is-dragging"); });
		var sim = $("#drop-sim");
		if (sim) {
			sim.setAttribute("aria-pressed", String(on));
			sim.textContent = on ? "Stop the pretend drag" : "Simulate dragging a file";
		}
		var hint = $("#drop-hint");
		if (hint) hint.hidden = !on;
	}
	function initDrop() {
		$$("[data-drop-root]").forEach(function (r) {
			var depth = 0;
			var hasFiles = function (e) { var t = e.dataTransfer && e.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, "Files") >= 0; };
			r.addEventListener("dragenter", function (e) {
				if (!hasFiles(e)) return;
				e.preventDefault();
				depth++;
				if (depth === 1) { setDropRoot(r, true); syncSim(); log("A file is being dragged over the chat"); }
			});
			r.addEventListener("dragover", function (e) {
				if (!hasFiles(e)) return;
				e.preventDefault();
				e.dataTransfer.dropEffect = "copy";
			});
			r.addEventListener("dragleave", function (e) {
				if (!hasFiles(e)) return;
				depth = Math.max(0, depth - 1);
				if (depth === 0) { setDropRoot(r, false); syncSim(); log("The file left the chat"); }
			});
			r.addEventListener("drop", function (e) {
				if (!hasFiles(e)) return;
				e.preventDefault();
				depth = 0;
				setDropRoot(r, false);
				syncSim();
				addFiles(r, Array.prototype.slice.call(e.dataTransfer.files).map(function (f) { return { name: f.name, size: f.size }; }));
			});
		});
	}
	doc.addEventListener("click", function (e) {
		var sim = e.target.closest && e.target.closest("#drop-sim");
		if (sim) {
			var on = sim.getAttribute("aria-pressed") !== "true";
			$$("[data-drop-root]").forEach(function (r) { setDropRoot(r, on); });
			syncSim();
			log(on ? "Pretending a file is dragged over the chat" : "Stopped the pretend drag");
			return;
		}
		var area = e.target.closest && e.target.closest(".composer-drop");
		if (area) {
			var root = area.closest("[data-drop-root]");
			if (!root || !root.classList.contains("is-dragging")) return;
			var f = DEMO_FILES[0];
			setDropRoot(root, false);
			syncSim();
			addFiles(root, [f]);
			return;
		}
		var at = e.target.closest && e.target.closest("[data-attach]");
		if (at) {
			var r2 = at.closest("[data-drop-root], [data-pop-chat]");
			if (!r2) return;
			var d = DEMO_FILES[demoIx++ % DEMO_FILES.length];
			addFiles(r2, [d]);
			return;
		}
		var rm = e.target.closest && e.target.closest(".composer-chips .chip-remove");
		if (rm) {
			var chip = rm.closest(".chip");
			var box = chip.parentNode;
			log("Removed " + chip.getAttribute("data-file"));
			chip.remove();
			if (!box.children.length) box.hidden = true;
		}
	});

	/* ============================================================ pop-ups */
	var POP_GROUP = { "1": "a", "2": "a", "3": "b", "4": "c", "5": "c", "6": "a" };
	function popShow(n) {
		var g = POP_GROUP[n];
		$$("[data-pop-group]").forEach(function (el) { el.hidden = el.getAttribute("data-pop-group") !== g; });
		$$("[data-pop-case]").forEach(function (el) { el.hidden = el.getAttribute("data-pop-case").split(" ").indexOf(n) < 0; });
	}
	var NEW_REPLY = "Done. I dropped the line about the attached pack and folded the retention point into the first paragraph. The figures are unchanged, and Q4 is still marked as a forecast.";
	var CLEAR_TEXT = "Summarise the Q3 board pack in three lines for the family chat";
	function popRun(root, kind) {
		if (!root) return;
		if (kind === "edit") {
			var users = $$(".msg-user", root);
			var f = $(".composer-input", root);
			f.value = users.length ? users[users.length - 1].textContent : "";
			fire(f, "input");
			f.focus();
			log("Edit confirmed: the message is in the composer");
		} else {
			var reps = $$(".msg-assistant", root);
			var last = reps[reps.length - 1];
			var old = last.innerHTML;
			var tok = (root.__tok = (root.__tok || 0) + 1);
			last.innerHTML = dots();
			setBusy(root, true, function () { last.innerHTML = old; log("Regenerate stopped: the old reply stays"); });
			log("Regenerate confirmed: writing a new reply");
			sleep(1300).then(function () {
				if (root.__tok !== tok) return;
				last.innerHTML = "<p>" + NEW_REPLY + "</p>";
				setBusy(root, false);
				log("The new reply replaced the old one in this chat");
			});
		}
	}
	doc.addEventListener("click", function (e) {
		var b = e.target.closest && e.target.closest("[data-pop-regen]");
		if (b) {
			var root = b.closest("[data-pop-chat]");
			var kind = b.getAttribute("data-pop-regen");
			var br = $("#pop-branches");
			if (br && !br.checked) {
				log("No branches in this chat: " + kind + " runs at once, nothing to ask");
				popRun(root, kind);
				return;
			}
			if (window.kitOpen) window.kitOpen(root.getAttribute("data-pop-p") + (kind === "edit" ? "confirm-edit" : "confirm-regen"), b);
			return;
		}
		var g = e.target.closest && e.target.closest("[data-pop-go]");
		if (g) popRun(g.closest("[data-pop-chat]"), g.getAttribute("data-pop-go"));
	});

	/* ---- /clear: no confirm, a toast with Undo ---- */
	function seedDraft(root) {
		var f = $(".composer-input", root);
		f.value = CLEAR_TEXT;
		fire(f, "input");
		var c = $(".composer-chips", root);
		c.innerHTML = chipHTML("q3-board-summary.md", "4 KB");
		c.hidden = false;
		$("[data-cmd-tray]", root).hidden = true;
	}
	function runClear(root, rawText) {
		var f = $(".composer-input", root);
		var chips = $(".composer-chips", root);
		var snap = { text: rawText.replace(/\s*\/[a-z]*\s*$/i, ""), chips: chips.innerHTML };
		f.value = "";
		chips.innerHTML = "";
		chips.hidden = true;
		$("[data-cmd-tray]", root).hidden = true;
		fire(f, "input");
		log("/clear: the draft and what was attached are cleared at once (no question asked)");
		toast({
			text: "Draft cleared", type: "info", in: f,
			action: {
				label: "Undo",
				onClick: function () {
					f.value = snap.text;
					chips.innerHTML = snap.chips;
					chips.hidden = !snap.chips;
					fire(f, "input");
					f.focus();
					log("Undo: the draft is back");
				},
			},
		});
	}
	doc.addEventListener("input", function (e) {
		var f = e.target;
		if (!f.matches || !f.matches(".composer-input")) return;
		var root = f.closest("[data-pop-chat]");
		if (!root) return;
		var m = /(?:^|\s)(\/[a-z]*)$/i.exec(f.value);
		$("[data-cmd-tray]", root).hidden = !(m && "/clear".indexOf(m[1].toLowerCase()) === 0);
	});
	doc.addEventListener("click", function (e) {
		var c = e.target.closest && e.target.closest("[data-cmd='clear']");
		if (!c) return;
		var root = c.closest("[data-pop-chat]");
		runClear(root, $(".composer-input", root).value);
	});
	function popSend(root, text) {
		var turn = $(".thread-inner", root);
		var tok = (root.__tok = (root.__tok || 0) + 1);
		turn.insertAdjacentHTML("beforeend", userHTML(text, false) + '<div class="msg" data-slot>' + thinking() + "</div>");
		scrollBottom(root);
		var slot = lastSlot(turn);
		setBusy(root, true, function () { slot.innerHTML = stoppedLine(); });
		sleep(1100).then(function () {
			if (root.__tok !== tok) return;
			slot.innerHTML = replyHTML("Got it. (A demo reply.)");
			setBusy(root, false);
			scrollBottom(root);
		});
	}
	/* One listener for every composer on the page. The kit disables Send right after this event, so a
	   reply that needs the Stop button waits one tick before it swaps it in. */
	doc.addEventListener("kit:send", function (e) {
		var f = e.target;
		var text = (e.detail && e.detail.text) || "";
		var errRoot = f.closest && f.closest("[data-err-root]");
		if (errRoot) { setTimeout(function () { errSend(errRoot, text); }, 0); return; }
		var root = f.closest && f.closest("[data-pop-chat]");
		if (!root) return;
		if (/(?:^|\s)\/clear$/i.test(text)) { runClear(root, text); return; }
		setTimeout(function () { popSend(root, text); }, 0);
	});
	doc.addEventListener("click", function (e) {
		var r = e.target.closest && e.target.closest("[data-pop-reset='draft']");
		if (r) {
			$$("[data-pop-chat]").forEach(seedDraft);
			log("The demo draft is back");
		}
	});

	/* ---- the danger confirm (Settings > Skills) ---- */
	var delRow = null;
	var skillsHTML = {};
	doc.addEventListener("click", function (e) {
		var b = e.target.closest && e.target.closest("[data-del-skill]");
		if (b) {
			var root = b.closest("[data-skills-root]");
			delRow = b.closest("[data-skill]");
			var name = delRow.getAttribute("data-skill");
			$("[data-skill-title]", root).textContent = "Delete “" + name + "”?";
			if (window.kitOpen) window.kitOpen($(".layer[id$='confirm-skill']", root).id, b);
			return;
		}
		var c = e.target.closest && e.target.closest("[data-skill-confirm]");
		if (c && delRow) {
			var nm = delRow.getAttribute("data-skill");
			$$("[data-parent='" + nm.replace(/'/g, "\\'") + "']").forEach(function (v) { v.remove(); });
			delRow.remove();
			delRow = null;
			log("Deleted “" + nm + "”");
			toast({ text: "Deleted “" + nm + "”", type: "success", duration: 3500, in: c });
			return;
		}
		var rs = e.target.closest && e.target.closest("[data-pop-reset='skills']");
		if (rs) {
			$$("[data-skills-list]").forEach(function (l) { l.innerHTML = skillsHTML[l.getAttribute("data-skills-list")]; });
			log("The skills list is back");
		}
	});

	/* ---- the Link popover ---- */
	function linkPop(root) { return $("[data-link-pop]", root); }
	function prepLink(root) {
		var pop = linkPop(root);
		var sel = $(".sel-phrase.is-selected", root);
		var input = $("input", pop);
		var has = !!(sel && sel.classList.contains("doc-link"));
		input.value = has ? sel.getAttribute("data-href") || "" : "";
		$("[data-remove-link]", pop).hidden = !has;
		$("[data-add-link]", pop).textContent = has ? "Update link" : "Add link";
		$("[data-add-link]", pop).disabled = !input.value.trim();
		setTimeout(function () { input.focus(); }, 30);
	}
	function addLink(root) {
		var pop = linkPop(root);
		var input = $("input", pop);
		var sel = $(".sel-phrase.is-selected", root);
		var v = input.value.trim();
		if (!sel || !v) return;
		if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = "https://" + v;
		if (sel.tagName !== "A") {
			var a = doc.createElement("a");
			a.href = "#";
			a.className = "sel-phrase doc-link is-selected";
			a.textContent = sel.textContent;
			sel.replaceWith(a);
			sel = a;
		}
		sel.setAttribute("data-href", v);
		if (window.kitClose) window.kitClose(pop.id);
		log("Link set on “" + sel.textContent + "”: " + v);
	}
	function removeLink(root) {
		var pop = linkPop(root);
		var sel = $(".sel-phrase.is-selected", root);
		if (sel && sel.tagName === "A") {
			var s = doc.createElement("span");
			s.className = "sel-phrase is-selected";
			s.textContent = sel.textContent;
			sel.replaceWith(s);
			log("Link removed from “" + s.textContent + "”");
		}
		if (window.kitClose) window.kitClose(pop.id);
	}
	doc.addEventListener("click", function (e) {
		var p = e.target.closest && e.target.closest(".sel-phrase");
		if (p) {
			var root = p.closest("[data-doc-root]");
			$$(".sel-phrase.is-selected", root).forEach(function (x) { x.classList.remove("is-selected"); });
			p.classList.add("is-selected");
			log("Selected “" + p.textContent + "”");
			return;
		}
		var lb = e.target.closest && e.target.closest("[data-link-btn]");
		if (lb) { prepLink(lb.closest("[data-doc-root]")); return; }
		var add = e.target.closest && e.target.closest("[data-add-link]");
		if (add) { addLink(add.closest("[data-doc-root]")); return; }
		var rem = e.target.closest && e.target.closest("[data-remove-link]");
		if (rem) removeLink(rem.closest("[data-doc-root]"));
	});
	doc.addEventListener("input", function (e) {
		if (!e.target.matches || !e.target.matches("[data-link-pop] input")) return;
		$("[data-add-link]", e.target.closest("[data-link-pop]")).disabled = !e.target.value.trim();
	});
	doc.addEventListener("keydown", function (e) {
		if (e.key !== "Enter" || !e.target.matches || !e.target.matches("[data-link-pop] input")) return;
		e.preventDefault();
		addLink(e.target.closest("[data-doc-root]"));
	});

	/* ---- tabs: rename in place (the kit's inline-edit takes the tab's place: a field, a tick and a close) ---- */
	var lastTab = null;
	function startRename(tab) {
		if (!tab || $(".inline-edit", tab)) return;
		var main = $(".tab-strip-main", tab);
		var more = $(".tab-strip-more", tab);
		var old = main.textContent;
		var edit = doc.createElement("div");
		edit.className = "inline-edit";
		edit.innerHTML =
			'<input class="input input-sm" aria-label="Tab name" maxlength="80" autocomplete="off" spellcheck="false">' +
			'<button type="button" class="btn-icon-bare btn-sm is-on" aria-label="Save" data-rename="save">' + ic("check", 16, 2) + "</button>" +
			'<button type="button" class="btn-icon-bare btn-sm" aria-label="Cancel" data-rename="cancel">' + ic("x", 16, 2) + "</button>";
		var input = $("input", edit);
		input.value = old;
		main.hidden = true;
		more.hidden = true;
		tab.insertBefore(edit, main);
		var born = Date.now();
		var done = false;
		input.focus();
		input.select();
		function finish(save) {
			if (done) return;
			done = true;
			var v = input.value.trim();
			if (save && v && v !== old) {
				main.textContent = v;
				log("Renamed the tab “" + old + "” to “" + v + "”");
			} else log(save ? "Rename: nothing changed" : "Rename cancelled");
			edit.remove();
			main.hidden = false;
			more.hidden = false;
			main.focus();
		}
		// a press on the tick or the close must not take the focus from the field (that would read as "clicked away")
		edit.addEventListener("mousedown", function (ev) { if (ev.target.closest("button")) ev.preventDefault(); });
		edit.addEventListener("click", function (ev) {
			var b = ev.target.closest("[data-rename]");
			if (b) finish(b.getAttribute("data-rename") === "save");
		});
		input.addEventListener("keydown", function (ev) {
			if (ev.key === "Enter") { ev.preventDefault(); finish(true); }
			else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); finish(false); }
		});
		input.addEventListener("blur", function (ev) {
			if (Date.now() - born < 250) { input.focus(); return; }
			if (ev.relatedTarget && edit.contains(ev.relatedTarget)) return; // the tick or the close has it
			finish(true);
		});
	}
	doc.addEventListener("dblclick", function (e) {
		var m = e.target.closest && e.target.closest(".tab-strip-main");
		if (m) startRename(m.closest(".tab-strip-item"));
	});
	doc.addEventListener("click", function (e) {
		var more = e.target.closest && e.target.closest(".tab-strip-more");
		if (more) { lastTab = more.closest(".tab-strip-item"); return; }
		var m = e.target.closest && e.target.closest(".tab-strip-main");
		if (m) {
			var tab = m.closest(".tab-strip-item");
			var root = tab.closest("[data-doc-root]");
			$$(".tab-strip-item", root).forEach(function (t) { t.setAttribute("aria-current", String(t === tab)); });
			$$(".doc-body", root).forEach(function (bd) { bd.hidden = bd.getAttribute("data-tab") !== tab.getAttribute("data-tab"); });
			return;
		}
		var act = e.target.closest && e.target.closest("[data-tab-act]");
		if (!act) return;
		var which = act.getAttribute("data-tab-act");
		if (which === "rename") {
			var t = lastTab;
			setTimeout(function () { startRename(t); }, 40);
		} else if (which === "close" && lastTab) {
			log("Closed the tab “" + $(".tab-strip-main", lastTab).textContent + "” (not part of this demo)");
		}
	});
	doc.addEventListener("click", function (e) {
		var r = e.target.closest && e.target.closest("[data-pop-reset='tabs']");
		if (r) {
			$$("[data-doc-root]").forEach(function (root) {
				var names = { q3: "Q3 board summary", notes: "Revenue notes", src: "Sources" };
				$$(".tab-strip-item", root).forEach(function (t) { $(".tab-strip-main", t).textContent = names[t.getAttribute("data-tab")]; });
			});
			log("The tab names are back");
		}
	});

	/* ---- a failed move: a toast with Retry ---- */
	var lastRow = "Birthday party checklist";
	var prevChecked = null;
	function failMove(title, project, where) {
		toast({
			type: "error", in: where,
			text: "Couldn't move the chat. Check your connection and try again.",
			action: {
				label: "Retry",
				onClick: function () {
					log("Retry worked: “" + title + "” moved to " + project);
					toast({ type: "success", text: "Moved “" + title + "” to " + project, duration: 3500, in: where });
				},
			},
		});
		log("The move failed (demo): a toast with Retry, not a browser box");
	}
	doc.addEventListener("click", function (e) {
		var m = e.target.closest && e.target.closest(".sb-more[data-menu]");
		if (m) { var t = $(".sb-title", m.closest(".sb-row")); if (t) lastRow = t.textContent; }
	});
	doc.addEventListener("click", function (e) {
		var it = e.target.closest && e.target.closest(".menu-item[role='menuitemradio']");
		var menu = it && it.closest(".menu");
		if (menu && /move-menu$/.test(menu.id) && menu.closest("[data-pop-chat]")) prevChecked = $$(".menu-item[aria-checked='true']", menu)[0] || null;
	}, true);
	doc.addEventListener("click", function (e) {
		var it = e.target.closest && e.target.closest(".menu-item[role='menuitemradio']");
		var menu = it && it.closest(".menu");
		if (!menu || !/move-menu$/.test(menu.id) || !menu.closest("[data-pop-chat]")) return;
		var project = $(".menu-text", it).textContent;
		$$(".menu-item[role='menuitemradio']", menu).forEach(function (x) { x.setAttribute("aria-checked", String(x === prevChecked)); });
		failMove(lastRow, project, it);
	});
	doc.addEventListener("click", function (e) {
		var s = e.target.closest && e.target.closest("#pop-sim-move");
		if (!s) return;
		var root = $$("[data-pop-chat]").filter(visible)[0];
		failMove("Birthday party checklist", "Balatoni nyaralás", root);
	});

	/* ============================================================ Before: crop or full frame */
	doc.addEventListener("click", function (e) {
		var b = e.target.closest && e.target.closest("[data-shot-toggle]");
		if (!b) return;
		var wrap = b.closest(".shot-wrap");
		var full = b.getAttribute("aria-pressed") !== "true";
		$$("img.shot", wrap).forEach(function (img) {
			var u = img.getAttribute(full ? "data-full" : "data-crop");
			if (u) img.src = u;
		});
		b.setAttribute("aria-pressed", String(full));
		b.textContent = full ? "Show the crop" : "Show the full screenshot";
	});

	/* ============================================================ the topics' own switches */
	doc.addEventListener("kit:change", function (e) {
		var seg = e.target.closest && e.target.closest("#ctx-seg, #err-seg, #pop-seg");
		var opt = e.target.closest && e.target.closest("[data-value]");
		var v = (e.detail && e.detail.value) || (opt && opt.getAttribute("data-value"));
		if (seg && seg.id === "ctx-seg") {
			roomKey = v;
			applyRoom();
			log("Room used: " + ROOM.levels[v].pct + "%");
		} else if (seg && seg.id === "err-seg") {
			errCase = v;
			var net = $("#err-net");
			if (net) net.hidden = v !== "2";
			$$("[data-err-root]").forEach(errSeed);
			log("Failure case " + v);
		} else if (seg && seg.id === "pop-seg") {
			popShow(v);
			log("Pop-up case " + v);
		}
	});
	doc.addEventListener("click", function (e) {
		var n = e.target.closest && e.target.closest("#err-net");
		if (n) { doc.dispatchEvent(new Event("pg:net-back")); log("The network is back"); }
	});
	function boot() {
		applyRoom();
		applyModel();
		$$("[data-err-root]").forEach(errSeed);
		$$("[data-pop-chat]").forEach(seedDraft);
		$$("[data-skills-list]").forEach(function (l) { skillsHTML[l.getAttribute("data-skills-list")] = l.innerHTML; });
		popShow("1");
		initDrop();
		syncSim();
		scrollAll();
		setTimeout(scrollAll, 150);
		window.addEventListener("hashchange", function () { setTimeout(scrollAll, 60); });
		window.addEventListener("kit:state", function () { setTimeout(scrollAll, 60); });
		window.addEventListener("load", function () { setTimeout(scrollAll, 60); });
	}
	if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
	else boot();
})();
