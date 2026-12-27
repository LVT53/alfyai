// Live comparison check on STAGING: node live.mjs <v6|v7> [case,case...]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const RUN = process.argv[2];
if (!["v6", "v7"].includes(RUN)) throw new Error("usage: live.mjs <v6|v7> [cases]");
const ONLY = process.argv[3]?.split(",");
const DIR = "/root/ai-sdk-7-live";
const BASE = "http://127.0.0.1:3002";
const ORIGIN = "https://ai.dev.alfydesign.com";
const DB = "/home/alfydesign/apps/langflow-chat-dev/shared/data/chat.db";
const MISTRAL = "provider:7107c713-f6ff-483b-aba3-72556d569949:c45389f7-2daa-4911-8da9-b679f7657089";
const SPARE_P = "23a50e78-cca9-42dc-9647-0ea46fc2d929";
const SPARE = `provider:${SPARE_P}:52be9760-6b0e-4693-a15c-bcbc8df6badb`;
const EMAIL = process.env.EMAIL, PASSWORD = process.env.PASSWORD;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const runStart = Date.now();

let cookie = "";
async function api(path, init = {}) {
	const headers = { origin: ORIGIN, ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) };
	if (!(init.body instanceof FormData) && !headers["content-type"]) headers["content-type"] = "application/json";
	const res = await fetch(`${BASE}${path}`, { ...init, headers });
	const sc = res.headers.getSetCookie?.() ?? [];
	if (sc.length) cookie = sc.map((c) => c.split(";")[0]).join("; ");
	return res;
}
async function json(path, init) {
	const res = await api(path, init);
	let body = null;
	try { body = await res.json(); } catch {}
	return { status: res.status, ok: res.ok, body };
}
const post = (path, body) => json(path, { method: "POST", body: JSON.stringify(body) });
const sql = (q) => {
	const out = execFileSync("sqlite3", ["-cmd", ".timeout 8000", "-json", DB, q], { encoding: "utf8" });
	return out.trim() ? JSON.parse(out) : [];
};
const relayLines = () =>
	existsSync(`${DIR}/requests.jsonl`)
		? readFileSync(`${DIR}/requests.jsonl`, "utf8").split("\n").filter(Boolean).map(JSON.parse)
		: [];
async function settle(min = 8000) {
	await sleep(min);
	for (let i = 0; i < 90; i++) {
		const s = await (await fetch("http://127.0.0.1:39207/status")).json();
		if (s.inflight === 0) return;
		await sleep(2000);
	}
}
function requests(from, to = Date.now()) {
	const all = relayLines().filter((l) => l.t >= from && l.t <= to);
	const sum = (k) => all.reduce((a, l) => a + (l[k] ?? 0), 0);
	const kinds = {};
	for (const l of all) kinds[l.kind] = (kinds[l.kind] ?? 0) + 1;
	return {
		chat: all.filter((l) => l.kind === "chat").length, kinds,
		promptTokens: sum("prompt"), completionTokens: sum("completion"), cachedTokens: sum("cached"),
		queuedMs: sum("queuedMs"),
		list: all.map((l) => ({
			at: l.t - from, kind: l.kind, sys: l.sys, path: l.path.replace("/chat/completions", ""), model: l.model, stream: l.stream,
			messages: l.messages, tools: l.tools, toolChoice: l.toolChoice, status: l.status, finish: l.finish,
			prompt: l.prompt, completion: l.completion, ms: l.ms, queuedMs: l.queuedMs, clientLeft: l.clientLeft,
			faultFired: l.faultFired, sawToolCall: l.sawToolCall,
		})),
	};
}

async function conversation(title) {
	const r = await post("/api/conversations", title ? { title: `ai7 ${RUN} ${title}` } : {});
	const id = r.body?.id ?? r.body?.conversation?.id ?? r.body?.conversationId;
	if (!id) throw new Error(`conversation ${r.status}`);
	return id;
}

// Reads one reply stream (a message or an answer to a question).
async function stream(path, body, opts = {}) {
	const started = Date.now();
	const streamId = body.streamId;
	const out = { httpStatus: null, firstTextMs: null, totalMs: null, finishReason: null, outcome: null, stopCause: null, modelId: null, warnings: null, errors: [], tools: [], answerChars: 0, stopAt: null };
	const ctl = new AbortController();
	const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 420_000);
	const calls = new Map();
	const blocks = new Map();
	let structural = false, legacy = "", answer = "";
	const stop = () => {
		if (out.stopAt) return;
		out.stopAt = Date.now();
		post("/api/chat/stream/stop", { streamId }).then((r) => { out.stopped = r.body?.stopped ?? r.status; });
	};
	try {
		const res = await api(path, { method: "POST", body: JSON.stringify(body), signal: ctl.signal });
		out.httpStatus = res.status;
		if (!res.ok || !res.body) {
			out.errors.push((await res.text()).slice(0, 200));
			return { ...out, answer: "" };
		}
		const reader = res.body.getReader();
		const dec = new TextDecoder();
		let buf = "";
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			buf += dec.decode(value, { stream: true });
			let i;
			while ((i = buf.indexOf("\n")) >= 0) {
				const line = buf.slice(0, i).trim();
				buf = buf.slice(i + 1);
				if (!line.startsWith("data:")) continue;
				let p;
				try { p = JSON.parse(line.slice(5)); } catch { continue; }
				if (p.type === "text-delta") legacy += p.delta ?? p.text ?? "";
				else if (p.type === "data-normal-chat-output") {
					structural = true;
					const e = p.data;
					const key = `${e.segmentId}/${e.attemptId}/${e.stepId}/${e.blockId}`;
					if (e.type === "block_start") blocks.set(key, { kind: e.kind, text: "" });
					else if (e.type === "block_delta" && blocks.has(key)) blocks.get(key).text += e.text ?? "";
				}
				if (p.data?.completion?.outcome) { out.outcome = p.data.completion.outcome; out.stopCause = p.data.completion.stopCause; }
				if (p.type === "data-tool-call" && p.data?.name) {
					const c = p.data;
					const id = c.callId ?? `${c.name}:${calls.size}`;
					const row = calls.get(id) ?? { name: c.name, states: [], atMs: Date.now() - started };
					if (row.states.at(-1) !== c.status) row.states.push(c.status);
					if (c.metadata?.ok === false) row.ok = false;
					if (c.metadata?.errorCode) row.errorCode = c.metadata.errorCode;
					if (c.metadata?.reasonCode) row.reason = c.metadata.reasonCode;
					calls.set(id, row);
					if (opts.stopOnTool === c.name && c.status === "running") setTimeout(stop, 3000);
				} else if (p.type === "data-stream-metadata" && p.data) {
					if (p.data.completion) { out.outcome = p.data.completion.outcome; out.stopCause = p.data.completion.stopCause; }
					if (p.data.modelId) out.modelId = p.data.modelId;
					if (p.data.modelDisplayName) out.modelName = p.data.modelDisplayName;
					if (p.data.completionWarningCodes) out.warnings = p.data.completionWarningCodes;
					if (p.data.wasStopped) out.wasStopped = true;
				} else if (p.type === "data-stream-error" || p.type === "error") {
					out.errors.push(String(p.data?.code ?? p.data?.message ?? p.errorText ?? "error").slice(0, 120));
				} else if (p.type === "finish") out.finishReason = p.finishReason ?? "finish";
				answer = structural
					? [...blocks.values()].filter((b) => !/reason|think/i.test(b.kind)).map((b) => b.text).join("")
					: legacy;
				if (answer.trim() && out.firstTextMs === null) out.firstTextMs = Date.now() - started;
				if (opts.stopAfterChars && answer.length >= opts.stopAfterChars) stop();
			}
		}
	} catch (e) {
		out.errors.push(`client: ${e.name}`);
	} finally {
		clearTimeout(timer);
	}
	out.totalMs = Date.now() - started;
	out.tools = [...calls.entries()].map(([callId, r]) => ({ callId, ...r }));
	out.answerChars = answer.trim().length;
	return { ...out, answer };
}

let seq = 0;
const sid = () => `ai7-${RUN}-${Date.now()}-${seq++}`;
async function turn(conversationId, message, { model = MISTRAL, extra = {}, settleMs, ...opts } = {}) {
	const from = Date.now();
	const r = await stream("/api/chat/stream", { conversationId, message, model, streamId: sid(), ...extra }, opts);
	await settle(settleMs);
	return { ...r, relay: requests(from), from };
}
const has = (r, re) => re.test(r.answer.replace(/[,\s ]/g, ""));
const view = (r) => {
	const { answer, from, ...rest } = r;
	return { ...rest, hasAnswer: rest.answerChars > 0, answerHead: answer.replace(/\s+/g, " ").slice(0, 200) };
};

const OUT = `${RUN}${process.env.OUT ?? ""}`;
const results = existsSync(`${DIR}/results-${OUT}.json`) && ONLY ? JSON.parse(readFileSync(`${DIR}/results-${OUT}.json`)) : [];
const save = () => writeFileSync(`${DIR}/results-${OUT}.json`, JSON.stringify(results, null, 1));
async function run(name, times, fn) {
	if (ONLY && !ONLY.includes(name.split("-")[0]) && !ONLY.includes(name)) return;
	times = Number(process.env.REPS) || times;

	for (let i = 1; i <= times; i++) {
		let rec;
		try { rec = await fn(i); } catch (e) { rec = { error: String(e.message).slice(0, 200) }; }
		results.push({ case: name, rep: i, at: new Date().toISOString(), ...rec });
		save();
		const t = rec.turn ?? rec.turns?.at(-1) ?? {};
		console.log(`${name}#${i} outcome=${t.outcome} stop=${t.stopCause} finish=${t.finishReason} chatReq=${t.relay?.chat} kinds=${JSON.stringify(t.relay?.kinds)} first=${t.firstTextMs} total=${t.totalMs} chars=${t.answerChars} tools=${(t.tools ?? []).map((c) => `${c.name}:${c.states.join(">")}`).join(",")} err=${JSON.stringify(t.errors ?? rec.error)} ${rec.check !== undefined ? `check=${JSON.stringify(rec.check)}` : ""}`);
	}
}

function png(w, h) {
	const raw = Buffer.alloc((w * 3 + 1) * h, 255);
	for (let y = 0; y < h; y++) {
		raw[y * (w * 3 + 1)] = 0;
		for (let x = 0; x < w; x++) {
			const o = y * (w * 3 + 1) + 1 + x * 3;
			if ((x - 130) ** 2 + (y - 128) ** 2 < 80 ** 2) raw.set([220, 20, 20], o);
			if (x > 310 && x < 450 && y > 60 && y < 200) raw.set([20, 40, 220], o);
		}
	}
	const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
	const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
	const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
	const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const login = await post("/api/auth/login", { email: EMAIL, password: PASSWORD, rememberMe: false });
if (!login.ok) throw new Error(`login ${login.status}`);

// Gate: one plain turn. A 401 from the model server ends the run.
{
	const cid = await conversation("gate");
	const r = await turn(cid, "Reply with the single word: ready.", {});
	console.log("GATE", JSON.stringify({ outcome: r.outcome, errors: r.errors, chars: r.answerChars, relay: r.relay.list }));
	if (r.relay.list.some((l) => l.status === 401) || r.answerChars === 0 || !r.relay.chat) {
		console.log("GATE FAILED");
		process.exit(2);
	}
	if (ONLY?.includes("gate")) process.exit(0);
}

await run("1-plain", 3, async (i) => {
	const r = await turn(await conversation(`plain ${i}`), "In two sentences, why is the sky blue?");
	return { turn: view(r) };
});
await run("2-onetool", 3, async (i) => {
	const r = await turn(await conversation(`python ${i}`), "Use the Python tool to compute the sum of the squares of the integers from 1 to 357, and tell me the result.");
	return { turn: view(r), check: has(r, /15230215/) };
});
await run("3-twotools", 3, async (i) => {
	const r = await turn(await conversation(`weather ${i}`), "Look up today's weather in Tartu, Estonia and in Porto, Portugal. Make both web lookups at the same time, as two separate tool calls in one step, then compare them in two sentences.");
	return { turn: view(r), check: { toolCalls: r.tools.length } };
});
await run("4-followup", 3, async (i) => {
	const cid = await conversation(`followup ${i}`);
	const a = await turn(cid, "What is 48 times 17? Answer with just the number.");
	const b = await turn(cid, "Now add 5 to that result. Answer with just the number.");
	return { turns: [view(a), view(b)], check: has(a, /816/) && has(b, /821/) };
});
async function stopCase(title, message, opts) {
	const cid = await conversation(title);
	const r = await turn(cid, message, { ...opts, settleMs: 40_000 });
	const stopRel = r.stopAt ? r.stopAt - r.from : null;
	const after = stopRel === null ? [] : r.relay.list.filter((l) => l.at > stopRel);
	return { turn: view(r), check: { stopSent: stopRel !== null, stopAtMs: stopRel, stopped: r.stopped, startedAfterStop: after.map((l) => l.kind) } };
}
await run("5-stoptext", 3, (i) => stopCase(`stop text ${i}`, "Write a story of about 900 words about a lighthouse keeper.", { stopAfterChars: 200 }));
await run("5x-stopplain", 0, (i) => stopCase(`stop plain ${i}`, "Write a story of about 900 words about a lighthouse keeper. Do not use any tools.", { stopAfterChars: 200 }));
await run("5-stoptool", 3, (i) => stopCase(`stop tool ${i}`, "Use the Python tool to run exactly this: import time; time.sleep(25); print('done'). Then tell me that it finished.", { stopOnTool: "run_python" }));

async function ask(title) {
	const cid = await conversation(title);
	const a = await turn(cid, "Help me plan a picnic. Before you suggest anything, use the ask_user tool to ask me one question, about which kind of food I prefer, with three options.");
	const q = await json(`/api/conversations/${cid}/questions`);
	const question = (q.body?.questions ?? []).find((x) => x.status === "waiting");
	return { cid, a, question };
}
async function answerQuestion(cid, qid) {
	const from = Date.now();
	const r = await stream(`/api/conversations/${cid}/questions/${qid}/answer`, { streamId: sid(), answer: { kind: "answered", answers: [{ picked: [0], ownWords: null }] } });
	await settle();
	const q = await json(`/api/conversations/${cid}/questions`);
	return { r: { ...r, relay: requests(from), from }, status: (q.body?.questions ?? []).find((x) => x.id === qid)?.status };
}
await run("6-ask", 2, async (i) => {
	const { cid, a, question } = await ask(`ask ${i}`);
	if (!question) return { turns: [view(a)], check: "no waiting question" };
	const b = await answerQuestion(cid, question.id);
	return { turns: [view(a), view(b.r)], check: { paused: a.outcome, questionAfter: b.status } };
});
await run("6-askpaused", 1, async () => {
	if (RUN === "v6") {
		const { cid, a, question } = await ask("ask left waiting");
		if (question) writeFileSync(`${DIR}/paused-v6.json`, JSON.stringify({ conversationId: cid, questionId: question.id }));
		return { turn: view(a), check: { left: Boolean(question), conversationId: cid, questionId: question?.id } };
	}
	const p = JSON.parse(readFileSync(`${DIR}/paused-v6.json`));
	const b = await answerQuestion(p.conversationId, p.questionId);
	return { turn: view(b.r), check: { resumedV6: true, questionAfter: b.status, ...p } };
});

const BEES = "Write four sentences about how bees communicate.";
const PY = "Use the Python tool to compute 1234 times 5678 and tell me the result.";
for (const fault of ["503", "drop-before", "drop-text", "drop-tool"]) {
	await run(`7-${fault}`, 2, async (i) => {
		sql(`update providers set base_url='http://127.0.0.1:39207/fault/${fault}/v1' where id='${SPARE_P}'`);
		const r = await turn(await conversation(`fault ${fault} ${i}`), fault === "drop-tool" ? PY : BEES, { model: SPARE, settleMs: 15_000 });
		sql(`update providers set base_url='http://192.168.1.96:30000/v1' where id='${SPARE_P}'`);
		const perName = {};
		for (const c of r.tools) perName[c.name] = (perName[c.name] ?? 0) + 1;
		return { turn: view(r), check: { answeredBy: r.modelId, paths: r.relay.list.filter((l) => l.kind === "chat").map((l) => `${l.path.split("/v1")[0] || "main"}:${l.status}:${l.finish ?? (l.faultFired ? "cut" : "-")}${l.tools ? "" : ":notools"}`), toolRowsPerName: perName, ...(fault === "drop-tool" ? { right: has(r, /7006652/) } : {}) } };
	});
}

await run("8-photo", 2, async (i) => {
	const cid = await conversation(`photo ${i}`);
	const bytes = png(512, 256);
	const name = `shapes-${RUN}-${i}.png`;
	const fd = new FormData();
	fd.append("file", new Blob([bytes], { type: "image/png" }), name);
	fd.append("conversationId", cid);
	const up = await json("/api/knowledge/upload", { method: "POST", body: fd, headers: { "x-alfyai-upload-name": name, "x-alfyai-upload-size": String(bytes.length) } });
	const id = up.body?.artifact?.id ?? up.body?.artifactId;
	if (!id) return { error: `upload ${up.status}` };
	await sleep(8000);
	const r = await turn(cid, "What shapes and colours are in this picture? One sentence.", { extra: { attachmentIds: [id] } });
	return { turn: view(r), check: /circle/i.test(r.answer) && /square/i.test(r.answer) && /red/i.test(r.answer) && /blue/i.test(r.answer) };
});

async function artifactCase(kind, message) {
	const cid = await conversation(kind);
	const r = await turn(cid, message, { timeoutMs: 900_000, settleMs: 20_000 });
	const list = await json(`/api/artifacts?conversationId=${cid}`);
	const row = (list.body?.artifacts ?? [])[0];
	if (!row) return { turn: view(r), check: { created: false } };
	let detail, verification = null;
	for (let i = 0; i < 24; i++) {
		detail = await json(`/api/artifacts/${row.id}?conversationId=${cid}`);
		verification = detail.body?.artifact?.metadata?.verification ?? row.verification ?? null;
		if (kind !== "app" || verification) break;
		await sleep(10_000);
	}
	const check = { created: true, kind: detail.body?.artifact?.kind, opens: detail.status, versions: detail.body?.versions?.length, verification: verification && { checked: verification.checked, verdict: verification.verdict } };
	if (kind === "app") {
		const app = await api(`/api/artifacts/${row.id}/app?conversationId=${cid}`);
		check.appRoute = app.status;
		check.appBytes = (await app.text()).length;
	}
	return { turn: view(r), check };
}
await run("9-document", 1, () => artifactCase("document", "Create a Document titled 'Balcony Herb Guide' with three short sections: basil, mint and parsley."));
await run("9-app", 2, () => artifactCase("app", "Create a small App: a tip calculator with a bill amount field, a tip percentage field and the total to pay."));

await run("10-atlas", 1, async () => {
	const cid = await conversation("atlas");
	const from = Date.now();
	const send = await post("/api/chat/send", { conversationId: cid, message: "Create a short Atlas report on how a sourdough starter works.", attachmentIds: [], linkedSources: [], atlasMode: true, atlasProfile: "overview", atlasAction: "create", parentAtlasId: null, clientAtlasTurnId: sid() });
	const jobId = send.body?.atlasJob?.id;
	if (!jobId) return { error: `atlas send ${send.status}` };
	let job, firstStage = "";
	while (Date.now() - from < 50 * 60_000) {
		await sleep(20_000);
		const d = await json(`/api/conversations/${cid}`);
		job = (d.body?.atlasJobs ?? []).find((j) => j.id === jobId);
		const line = `${job?.status} ${job?.stage} ${job?.progress?.percent}`;
		if (line !== firstStage) { console.log(`  atlas ${line} ${Math.round((Date.now() - from) / 1000)}s`); firstStage = line; }
		if (["succeeded", "failed", "cancelled"].includes(job?.status)) break;
	}
	await settle();
	const relay = requests(from);
	const byFinish = {};
	for (const l of relay.list) byFinish[`${l.status}:${l.finish}`] = (byFinish[`${l.status}:${l.finish}`] ?? 0) + 1;
	relay.list = [];
	const md = job?.outputs?.markdownChatGeneratedFileId;
	let chars = 0;
	if (md) chars = (await (await api(`/api/chat/files/${md}/download`)).text()).length;
	return { turn: { outcome: job?.status, totalMs: Date.now() - from, answerChars: chars, relay, tools: [], errors: job?.error ? [JSON.stringify(job.error).slice(0, 200)] : [] }, check: { conversationId: cid, sources: job?.sourceCounts, byFinish } };
});

for (const [lang, message] of [["en", "How do I repot a monstera plant? Answer briefly."], ["hu", "Hogyan süssek egyszerű kovászos kenyeret? Röviden válaszolj."]]) {
	await run(`11-title-${lang}`, 1, async () => {
		const cid = await conversation(null);
		const r = await turn(cid, message);
		const t = await post(`/api/conversations/${cid}/title`, {});
		await settle(2000);
		return { turn: view(r), check: { title: t.body?.title, titleRequests: relayLines().filter((l) => l.t >= r.from && l.kind === "title").length } };
	});
}

// Where the model calls of this run went, from the app's own billing rows (test account only).
const who = `(select id from users where email='${EMAIL.replace(/'/g, "''")}')`;
const usage = sql(`select provider_base_url url, provider_model_name model, model_id, count(*) n from usage_events where user_id=${who} and created_at>=${Math.floor(runStart / 1000)} group by 1,2,3`);
const log = execFileSync("journalctl", ["-u", "langflow-chat-dev.service", "--since", `@${Math.floor(runStart / 1000)}`, "--no-pager", "-o", "cat"], { encoding: "utf8", maxBuffer: 200e6 });
const errors = {};
for (const line of log.split("\n")) {
	if (!/\b(error|warn|warning|exception|failed)\b|Error:/i.test(line)) continue;
	const tag = line.match(/^\s*\[([A-Z0-9_ :-]+)\]/)?.[1] ?? (line.match(/^\s*(\w*Error)\b/)?.[1] || "untagged");
	errors[tag] = (errors[tag] ?? 0) + 1;
}
const inRun = relayLines().filter((l) => l.t >= runStart);
const paths = {};
for (const l of inRun) paths[`${l.path} ${l.model}`] = (paths[`${l.path} ${l.model}`] ?? 0) + 1;
const summary = { run: RUN, minutes: Math.round((Date.now() - runStart) / 60000), usage, relayPaths: paths, errorLogLines: errors, preferred: sql(`select preferred_model from users where email='${EMAIL.replace(/'/g, "''")}'`) };
sql(`update providers set base_url='http://192.168.1.96:30000/v1' where id='${SPARE_P}'`);
writeFileSync(`${DIR}/summary-${OUT}.json`, JSON.stringify(summary, null, 1));
console.log("SUMMARY", JSON.stringify(summary));
