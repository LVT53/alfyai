// OwnTracks user and device names are individual, case-sensitive recorder
// path components. The same validator protects assignments and device binds.
export function isOwnTracksName(value: string): boolean {
	return (
		value.length > 0 &&
		value.length <= 255 &&
		!value.startsWith(".") &&
		!/[\\/\p{Cc}]/u.test(value)
	);
}
