import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import { Agent } from "undici";
import { isPrivateHostname } from "../services/connections/host-locality";
import { isPrivateServiceAddress } from "./private-service-address";

function isLocalModelHost(host: string): boolean {
	return isIP(host)
		? isPrivateServiceAddress(host)
		: host === "host.docker.internal" || isPrivateHostname(host);
}

/** Admin can check the URL shape without probing a provider. The socket checks DNS. */
export function isLocalModelUrl(value: string): boolean {
	const url = URL.parse(value);
	return Boolean(
		url &&
			(url.protocol === "http:" || url.protocol === "https:") &&
			!url.username &&
			!url.password &&
			!url.hash &&
			!url.search &&
			isLocalModelHost(url.hostname.replace(/^\[|\]$/g, "")),
	);
}

const modelEndpointError = () =>
	new Error("Background processing requires a private model endpoint");

// The lookup feeds only checked addresses to the socket, so there is no second
// resolution. Keep the original URL for Host, TLS SNI and certificate checking.
const guardedLookup: LookupFunction = (hostname, options, callback) => {
	lookup(hostname, { all: true, order: "verbatim" }).then(
		(addresses) => {
			if (
				!addresses.length ||
				addresses.some(({ address }) => !isPrivateServiceAddress(address))
			) {
				callback(modelEndpointError(), "");
				return;
			}
			const family = options.family;
			const matches = addresses.filter(
				({ family: candidate }) =>
					!family ||
					family === candidate ||
					(family === "IPv4" && candidate === 4) ||
					(family === "IPv6" && candidate === 6),
			);
			if (!matches.length) {
				callback(modelEndpointError(), "");
				return;
			}
			if (options.all) callback(null, matches);
			else callback(null, matches[0].address, matches[0].family);
		},
		() => callback(modelEndpointError(), ""),
	);
};

// A regular Agent uses direct sockets even if the global dispatcher is a proxy.
const privateModelAgent = new Agent({ connect: { lookup: guardedLookup } });

/** Send a helper request directly to a private endpoint, without redirects. */
export function fetchLocalModel(
	input: RequestInfo | URL,
	init?: RequestInit,
	fetchImpl: typeof fetch = fetch,
): Promise<Response> {
	const url = input instanceof Request ? input.url : String(input);
	if (!isLocalModelUrl(url)) return Promise.reject(modelEndpointError());
	const options = {
		...init,
		redirect: "error",
		dispatcher: privateModelAgent,
	} as const;
	return fetchImpl(input, options);
}
