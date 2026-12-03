/** The reader's recent board steps, in memory for the lifetime of the board. */
export const HISTORY_LIMIT = 50;

const fields = ["nodes", "edges", "annotations"] as const;
type Field = (typeof fields)[number];
type Entity = { id: string };
type BoardState = Record<Field, Entity[]>;

type Delta = {
	field: Field;
	items: { id: string; before?: Entity; after?: Entity }[];
	order?: { before: string[]; after: string[] };
};

type Step = Delta[];
type Direction = "before" | "after";
export type BoardHistoryReplay = (
	steps: readonly string[],
	before: string,
	landed: string,
) => string[];

const byId = (entities: Entity[]) =>
	new Map(entities.map((entity) => [entity.id, entity]));

function stepBetween(beforeJson: string, afterJson: string): Step {
	const before: BoardState = JSON.parse(beforeJson);
	const after: BoardState = JSON.parse(afterJson);
	return fields.flatMap((field) => {
		const previous = byId(before[field]);
		const next = byId(after[field]);
		const items = [...new Set([...previous.keys(), ...next.keys()])].flatMap(
			(id) => {
				const before = previous.get(id);
				const after = next.get(id);
				return JSON.stringify(before) === JSON.stringify(after)
					? []
					: [{ id, before, after }];
			},
		);
		const orderedBefore = [...previous.keys()];
		const orderedAfter = [...next.keys()];
		const order =
			orderedBefore.length === orderedAfter.length &&
			orderedBefore.every((id, index) => id === orderedAfter[index])
				? undefined
				: { before: orderedBefore, after: orderedAfter };
		return items.length || order ? [{ field, items, order }] : [];
	});
}

function apply(json: string, step: Step, direction: Direction): string {
	const board: BoardState = JSON.parse(json);
	for (const { field, items, order } of step) {
		const entities = byId(board[field]);
		for (const item of items) {
			const value = item[direction];
			if (value) entities.set(item.id, value);
			else entities.delete(item.id);
		}
		board[field] = [];
		for (const id of order?.[direction] ?? []) {
			const entity = entities.get(id);
			if (entity) board[field].push(entity);
			entities.delete(id);
		}
		board[field].push(...entities.values());
	}
	return JSON.stringify(board);
}

export function createBoardHistory(limit = HISTORY_LIMIT) {
	const past: Step[] = [];
	const future: Step[] = [];

	function rebaseStack(
		stack: Step[],
		direction: Direction,
		before: string,
		landed: string,
		replay: BoardHistoryReplay,
	) {
		let cursor = before;
		const snapshots = [...stack]
			.reverse()
			.map((step) => (cursor = apply(cursor, step, direction)))
			.reverse();
		cursor = landed;
		const next = replay(snapshots, before, landed)
			.reverse()
			.map((target) => {
				const step =
					direction === "before"
						? stepBetween(target, cursor)
						: stepBetween(cursor, target);
				cursor = target;
				return step;
			});
		stack.splice(0, stack.length, ...next.reverse());
	}

	return {
		rebase(before: string, landed: string, replay: BoardHistoryReplay) {
			rebaseStack(past, "before", before, landed, replay);
			rebaseStack(future, "after", before, landed, replay);
		},
		push(before: string, after: string) {
			const step = stepBetween(before, after);
			if (!step.length) return;
			past.push(step);
			if (past.length > limit) past.shift();
			future.length = 0;
		},
		undo(current: string) {
			const step = past.pop();
			if (!step) return null;
			future.push(step);
			return apply(current, step, "before");
		},
		redo(current: string) {
			const step = future.pop();
			if (!step) return null;
			past.push(step);
			return apply(current, step, "after");
		},
		get undoDepth() {
			return past.length;
		},
		get redoDepth() {
			return future.length;
		},
	};
}
