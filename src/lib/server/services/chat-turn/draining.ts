// Whether this process is being emptied ahead of a deploy's restart.
//
// Process-local, and never survives a restart (a new process starts undrained),
// so a completed deploy needs no explicit un-drain; a deploy that stops before
// the restart undoes it itself (the trap in scripts/deploy.sh). What already
// runs is untouched by it: it only holds back NEW work. Read by the chat's
// stream admission (`checkStreamCapacity` in active-streams.ts, which the send,
// stream and retry routes ask) and by the Memory worker's claim
// (`memory-profile/worker-lanes.ts`). On its own, and importing nothing, so a
// background worker can ask without loading the chat turn.
let draining = false;

export function setDraining(value: boolean): void {
	draining = value;
}

export function isDraining(): boolean {
	return draining;
}
