/* Demo data for the file card, the file panel and the viewer. Data only: behaviour lives in files.js. Loads before it. */
(function () {
	"use strict";
	window.FL_DATA = {
		// file types: the tile's icon and the type's label
		types: {
			csv: { icon: "file-spreadsheet", label: "CSV" }, xlsx: { icon: "file-spreadsheet", label: "XLSX" },
			pdf: { icon: "file-text", label: "PDF" }, docx: { icon: "file-text", label: "DOCX" },
			md: { icon: "file-text", label: "MD" }, txt: { icon: "file-text", label: "TXT" },
			png: { icon: "file-image", label: "PNG" }, jpg: { icon: "file-image", label: "JPG" },
			zip: { icon: "file", label: "ZIP" }, atlas: { icon: "file-text", label: "Atlas report" }
		},

		// the demo files (a name, a type, its facts, the projects it is in; a text or table body; its versions and what changed)
		files: {
			budget: {
				id: "budget", name: "balatoni-koltsegvetes.csv", type: "csv", facts: "CSV · 176 B", when: "made just now", projects: ["Balatoni nyaralás"], body: "csv",
				rows: [["Tétel", "Összeg (Ft)"], ["Szállás (3 éjszaka)", "118000"], ["Étkezés", "95000"], ["Utazás (benzin és autópálya-matrica)", "42000"], ["Programok és belépők", "38000"], ["Tartalék", "50000"], ["Összesen", "343000"]],
				versions: [{ n: 2, when: "today, 14:31", what: "changed by Alfy" }, { n: 1, when: "today, 14:29", what: "made by Alfy" }],
				diffs: { 1: [["Tétel,Összeg (Ft)", "Tétel,Összeg (Ft)"], ["Szállás,110000", "Szállás (3 éjszaka),118000"], ["Étkezés,95000", "Étkezés,95000"], [null, "Tartalék,50000"], ["Összesen,300000", "Összesen,343000"]] }
			},
			plan: {
				id: "plan", name: "balatoni-utiterv.pdf", type: "pdf", facts: "PDF · 412 KB", when: "made just now", projects: ["Balatoni nyaralás"], body: "text",
				text: [["h", "Háromnapos program"], ["p", "Szombat: indulás Tihanyba, rövid séta a félszigeten, ebéd a kikötőnél, délután strand."], ["p", "Vasárnap: reggeli, kirándulás a Badacsonyra, vacsora a szálláson."], ["ul", ["Indulás 8 órakor", "Napernyő és fürdőruha", "Készpénz a kikötői büfékhez"]]]
			},
			pack: {
				id: "pack", name: "balatoni-csomaglista.docx", type: "docx", facts: "DOCX · 38 KB", when: "made just now", projects: ["Balatoni nyaralás"], body: "text",
				text: [["h", "Csomaglista"], ["ul", ["Fürdőruha, törölköző", "Napszemüveg és naptej", "Egy könnyű esőkabát", "Töltők és powerbank"]], ["p", "A gyerekeknek külön táska: játékok, uzsonna, váltóruha."]]
			},
			seg: {
				id: "seg", name: "revenue-by-segment.csv", type: "csv", facts: "CSV · 12 KB", when: "uploaded 30 Nov", projects: ["Q3 Revenue Program"], body: "csv",
				rows: [["segment", "q2", "q3"], ["Enterprise", "2.3", "2.8"], ["SMB", "1.0", "1.0"], ["Self-serve", "0.37", "0.4"], ["Partners", "0", "0.12"]],
				versions: [{ n: 3, when: "today, 09:12", what: "uploaded again" }, { n: 2, when: "30 Nov, 18:05", what: "uploaded again" }, { n: 1, when: "30 Nov, 09:30", what: "first upload" }],
				diffs: {
					2: [["segment,q2,q3", "segment,q2,q3"], ["Enterprise,2.3,2.6", "Enterprise,2.3,2.8"], ["SMB,1.0,1.0", "SMB,1.0,1.0"], ["Self-serve,0.37,0.31", "Self-serve,0.37,0.4"], [null, "Partners,0,0.12"]],
					1: [["segment,q2", "segment,q2,q3"], ["Enterprise,2.3", "Enterprise,2.3,2.8"], ["SMB,1.0", "SMB,1.0,1.0"], ["Self-serve,0.37", "Self-serve,0.37,0.4"], [null, "Partners,0,0.12"]]
				},
				read: "segment,q2,q3\nEnterprise,2.3,2.8\nSMB,1.0,1.0\nSelf-serve,0.37,0.4\nPartners,0,0.12"
			},
			atlas: {
				id: "atlas", name: "Q3 market scan", type: "atlas", facts: "Atlas report · 38 KB", when: "made 29 Nov", projects: ["Q3 Revenue Program"], body: "text",
				formats: [["Original (Markdown)", "file-text", "38 KB", "q3-market-scan.md"], ["PDF", "file-down", "212 KB", "q3-market-scan.pdf"], ["Word", "file-text", "64 KB", "q3-market-scan.docx"]],
				text: [["h", "What changed in the market"], ["p", "Four competitors cut prices in September. Demand in the mid-market grew 6% in Q3, while enterprise stayed flat."], ["h", "What it means for us"], ["ul", ["Keep the mid-market sales motion", "Watch the partner channel: two new resellers signed", "Revisit the self-serve price in January"]], ["p", "Fourteen sources were read for this report. They are listed at the end."]],
				versions: [{ n: 2, when: "today, 08:40", what: "updated by Alfy" }, { n: 1, when: "29 Nov, 16:20", what: "first draft by Alfy" }],
				diffs: { 1: [["Q3 market scan", "Q3 market scan"], ["Three competitors cut prices in September.", "Four competitors cut prices in September."], ["Demand in the mid-market is flat.", "Demand in the mid-market grew 6% in Q3."], [null, "Partner channel: two new resellers signed."]] },
				read: "# Q3 market scan\n\nFour competitors cut prices in September. Demand in the mid-market grew 6% in Q3, while enterprise stayed flat.\n\n## What it means for us\n- Keep the mid-market sales motion\n- Watch the partner channel\n- Revisit the self-serve price in January"
			},
			survey: { id: "survey", name: "customer-survey-summary-q3.pdf", type: "pdf", facts: "PDF · 96 KB", when: "uploaded 30 Nov", projects: ["Q3 Revenue Program"], body: "viewer", versions: [{ n: 1, when: "30 Nov, 09:30", what: "first upload" }] },
			photo: { id: "photo", name: "balaton-sunrise.jpg", type: "jpg", facts: "JPG · 447 KB", when: "uploaded 30 Nov", projects: ["Balatoni nyaralás"], body: "viewer", versions: [{ n: 1, when: "30 Nov, 09:41", what: "first upload" }] }
		},

		// what Alfy says above the card in each state
		say: {
			making: "Writing the budget table now.", done: "Done. The budget is a table you can open in Excel or any spreadsheet app. It lists accommodation, food, fuel and tickets for the four days.",
			failed: "I couldn't finish the table this time.", stopped: "Stopped. I didn't make the table.", deleted: "I made the budget table earlier, and it has since been deleted.",
			multi: "Here are the three files for the trip: the budget, the day-by-day plan and the packing list."
		}
	};
})();
