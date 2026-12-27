// Metadata-only relay in front of the local model server. Logs no text, no headers, no keys.
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import http from "node:http";

const UP = { host: "192.168.1.96", port: 30000 };
const LOG = "/root/ai-sdk-7-live/requests.jsonl";
const REAL_MODEL = "nemochonk-nano-uncensored";
const MAX = 2; // at most two upstream requests at a time
let active = 0;
let inflight = 0;
const queue = [];
const acquire = () =>
	new Promise((r) => (active < MAX ? (active++, r()) : queue.push(r)));
const release = () => (queue.length ? queue.shift()() : active--);

const textOf = (c) =>
	typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => p?.text ?? "").join("") : "";

function classify(body) {
	const sys = textOf(body?.messages?.find((m) => m.role === "system" || m.role === "developer")?.content);
	const head = sys.slice(0, 600).toLowerCase();
	let kind = "other";
	if (body?.tools?.length) kind = "chat";
	else if (/title generator|cím generátor/.test(head)) kind = "title";
	else if (/follow-?up/.test(head)) kind = "followups";
	else if (/summar/.test(head)) kind = "summary";
	else if (/memory/.test(head)) kind = "memory";
	return { kind, sys: sys ? createHash("sha256").update(sys.slice(0, 120)).digest("hex").slice(0, 8) : null };
}

http.createServer((req, res) => {
	if (req.url === "/status") return res.end(JSON.stringify({ inflight }));
	const chunks = [];
	req.on("data", (c) => chunks.push(c));
	req.on("end", async () => {
		const started = Date.now();
		let raw = Buffer.concat(chunks);
		let body = null;
		try { body = JSON.parse(raw); } catch {}
		const m = req.url.match(/^\/fault\/(503|drop-before|drop-text|drop-tool)(\/.*)$/);
		// Only the reply's own (streamed) requests are faulted: the spare row also serves
		// the app's non-streamed control calls, which pass through untouched.
		const fault = body?.stream === true ? (m?.[1] ?? null) : null;
		const path = m ? m[2] : req.url;
		const entry = {
			t: started, path: req.url, model: body?.model ?? null, stream: body?.stream === true,
			messages: body?.messages?.length ?? null, tools: body?.tools?.length ?? 0,
			toolChoice: typeof body?.tool_choice === "string" ? body.tool_choice : body?.tool_choice ? "named" : null,
			...classify(body), status: null, finish: null, prompt: null, completion: null, cached: null,
			queuedMs: 0, ms: null, clientLeft: false, faultFired: false, sawToolCall: false,
		};
		inflight++;
		let logged = false;
		let held = false;
		const done = () => {
			if (logged) return;
			logged = true;
			inflight--;
			if (held) release();
			entry.ms = Date.now() - started;
			appendFileSync(LOG, `${JSON.stringify(entry)}\n`);
		};
		if (fault === "503") {
			entry.status = 503;
			entry.faultFired = true;
			res.writeHead(503, { "content-type": "application/json" });
			res.end('{"error":{"message":"Service unavailable","type":"server_error"}}');
			return done();
		}
		if (fault === "drop-before") {
			entry.faultFired = true;
			req.socket.destroy();
			return done();
		}
		let gone = false;
		let upReq = null;
		let finished = false;
		res.on("close", () => {
			if (!finished && !entry.faultFired) entry.clientLeft = true;
			gone = true;
			upReq?.destroy();
			done();
		});
		await acquire();
		if (logged) return release();
		held = true;
		entry.queuedMs = Date.now() - started;
		if (fault && body) raw = Buffer.from(JSON.stringify({ ...body, model: REAL_MODEL }));
		const headers = { ...req.headers, host: `${UP.host}:${UP.port}`, "accept-encoding": "identity" };
		delete headers["transfer-encoding"];
		if (raw.length || req.method === "POST") headers["content-length"] = String(raw.length);
		upReq = http.request({ ...UP, method: req.method, path, headers }, (up) => {
			entry.status = up.statusCode;
			res.writeHead(up.statusCode, up.headers);
			let buf = "";
			let whole = "";
			let content = 0;
			const read = (j) => {
				const c = j?.choices?.[0];
				if (c?.finish_reason) entry.finish = c.finish_reason;
				if (c?.delta?.tool_calls || c?.message?.tool_calls) entry.sawToolCall = true;
				if (j?.usage) {
					entry.prompt = j.usage.prompt_tokens ?? null;
					entry.completion = j.usage.completion_tokens ?? null;
					entry.cached = j.usage.prompt_tokens_details?.cached_tokens ?? null;
				}
			};
			const cut = () => {
				entry.faultFired = true;
				upReq.destroy();
				// let the bytes already written leave before the socket is torn down
				setTimeout(() => res.socket?.destroy(), 150);
				done();
			};
			up.on("data", (d) => {
				if (entry.faultFired) return;
				const s = d.toString("utf8");
				if (!body?.stream) whole += s;
				buf += s;
				let i;
				while ((i = buf.indexOf("\n")) >= 0) {
					const line = buf.slice(0, i + 1);
					buf = buf.slice(i + 1);
					let j = null;
					if (line.startsWith("data:")) { try { j = JSON.parse(line.slice(5)); } catch {} }
					if (fault === "drop-tool" && (j?.choices?.[0]?.finish_reason || line.includes("[DONE]"))) return cut();
					read(j);
					if (fault) {
						res.write(line);
						if (fault === "drop-text" && j?.choices?.[0]?.delta?.content && ++content >= 8) return cut();
					}
				}
				if (!fault) res.write(d);
			});
			up.on("end", () => {
				if (entry.faultFired) return;
				if (!body?.stream) { try { read(JSON.parse(whole)); } catch {} }
				finished = true;
				if (fault && buf) res.write(buf);
				res.end();
				done();
			});
			up.on("error", () => { res.socket?.destroy(); done(); });
		});
		upReq.on("error", () => {
			if (gone || entry.faultFired) return;
			entry.status ??= 502;
			res.socket?.destroy();
			done();
		});
		upReq.end(raw);
	});
}).listen(39207, "127.0.0.1");
