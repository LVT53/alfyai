import { getContext, setContext } from "svelte";

type ReadFieldRefusal = (key: string) => string | undefined;
const context = Symbol("admin-config-field-refusals");

export function provideFieldRefusals(read: ReadFieldRefusal) {
	setContext(context, read);
}

export function readFieldRefusals() {
	return getContext<ReadFieldRefusal | undefined>(context);
}
