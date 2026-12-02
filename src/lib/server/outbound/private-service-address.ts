import { isIP } from "node:net";
import { isPrivateHostname } from "../services/connections/host-locality";

export function isPrivateServiceAddress(host: string): boolean {
	const family = isIP(host);
	if (family === 4)
		return isPrivateHostname(host) && !/^(?:0\.|169\.254\.)/.test(host);
	return family === 6 && (host === "::1" || /^f[cd][a-f0-9]{2}:/i.test(host));
}
