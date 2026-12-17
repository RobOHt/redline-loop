// Builds a .docx the way Word saves it after a lawyer edits the agent's draft
// with Track Changes on: the lawyer's revisions sit next to, and inside, the
// agent's. Used for the upload acceptance test.
import { writeFileSync } from "node:fs";
import JSZip from "jszip";
import { MATTERS, CLIENTS } from "../data/dataset";
import { runRulesAgent } from "../agent/rules";
import { applicableMemory } from "../core/audit";
import { memoryTimeline } from "../core/memory";
import { pairClauses, writeDocx } from "../core/docx/write";

const out = process.argv[2];
const m = MATTERS.find((x) => x.id === "northstar-3-kestrel")!;
const client = CLIENTS.find((c) => c.id === m.client)!;
const memory = memoryTimeline(client, MATTERS, "scoped").get(m.id)!;
const draft = runRulesAgent(m.id, m.original, applicableMemory(memory, m.client, m.documentType, m.id));
const bytes = await writeDocx({ title: m.title, author: "Redline Loop agent", date: "2026-11-02T09:00:00Z", clauses: pairClauses(m.original, draft.clauses, { "8.1": "From memory N-01" }) });
const zip = await JSZip.loadAsync(bytes);
let xml = await zip.file("word/document.xml")!.async("string");
const agentIns = /<w:ins w:id="(\d+)" w:author="Redline Loop agent" w:date="([^"]+)"><w:r><w:t xml:space="preserve">not exceed the fees paid or payable in the preceding twelve \(12\) months<\/w:t><\/w:r><\/w:ins>/;
if (!agentIns.test(xml)) throw new Error("agent insertion in 8.1 not found");
xml = xml.replace(agentIns, (_m, id, date) =>
  `<w:ins w:id="${id}" w:author="Redline Loop agent" w:date="${date}"><w:r><w:t xml:space="preserve">not exceed the fees paid or payable in the preceding </w:t></w:r></w:ins>` +
  `<w:ins w:id="901" w:author="Redline Loop agent" w:date="${date}"><w:del w:id="902" w:author="Jamie Lee" w:date="2026-11-02T15:10:00Z"><w:r><w:delText>twelve (12)</w:delText></w:r></w:del></w:ins>` +
  `<w:ins w:id="903" w:author="Jamie Lee" w:date="2026-11-02T15:10:00Z"><w:r><w:t>six (6)</w:t></w:r></w:ins>` +
  `<w:ins w:id="904" w:author="Redline Loop agent" w:date="${date}"><w:r><w:t xml:space="preserve"> months</w:t></w:r></w:ins>`,
);
// The lawyer adds the renewal discussion window at the end of 10.2.
const renewalEnd = /(<w:r><w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">10\.2 Renewal\. <\/w:t><\/w:r>[\s\S]*?)(<\/w:p>)/;
if (!renewalEnd.test(xml)) throw new Error("10.2 paragraph not found");
xml = xml.replace(renewalEnd, (_m, body, end) => `${body}<w:ins w:id="905" w:author="Jamie Lee" w:date="2026-11-02T15:12:00Z"><w:r><w:t xml:space="preserve"> The parties will meet to discuss any renewal during the thirty (30) days before the end of the then-current term.</w:t></w:r></w:ins>${end}`);
zip.file("word/document.xml", xml);
writeFileSync(out, await zip.generateAsync({ type: "uint8array" }));
console.log("wrote", out);
