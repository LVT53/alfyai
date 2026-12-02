import { mount } from "svelte";
import { uiLanguage } from "$lib/stores/settings";
import SectionIndexKitFixture from "./SectionIndexKitFixture.svelte";

uiLanguage.set(document.documentElement.lang === "hu" ? "hu" : "en");
mount(SectionIndexKitFixture, { target: document.body });
