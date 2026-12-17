import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { applySegments, redlineDiff, redlineSize } from "../src/core/diff";
import { writeDocx } from "../src/core/docx/write";
import { clauseViews, parseDocumentXml, parseDocx, splitClausePrefix } from "../src/core/docx/read";

describe("redline diff", () => {
  it("strikes whole phrases instead of interleaving words", () => {
    const segs = redlineDiff(
      "Each party's aggregate liability under this Agreement shall be unlimited.",
      "Each party's aggregate liability under this Agreement shall not exceed the fees paid in the preceding twelve (12) months.",
    );
    const changes = segs.filter((s) => s.type !== "equal");
    expect(changes).toEqual([
      { type: "delete", text: "be unlimited" },
      { type: "insert", text: "not exceed the fees paid in the preceding twelve (12) months" },
    ]);
  });

  it("round trips: accepting gives the new text, rejecting gives the old", () => {
    const pairs = [
      ["unless either party gives ninety (90) days' notice", "unless either party gives thirty (30) days' notice"],
      ["Customer shall pay within sixty (60) days.", "Customer shall pay each undisputed invoice within thirty (30) days of receipt."],
      ["", "New sentence."],
      ["Old sentence.", ""],
      ["Same.", "Same."],
    ];
    for (const [a, b] of pairs) {
      const segs = redlineDiff(a, b);
      expect(applySegments(segs, true)).toBe(b);
      expect(applySegments(segs, false)).toBe(a);
    }
  });

  it("strikes a whole spelled number, parenthesis included", () => {
    const changes = redlineDiff("in the preceding twelve (12) months.", "in the preceding six (6) months.").filter((s) => s.type !== "equal");
    expect(changes).toEqual([
      { type: "delete", text: "twelve (12)" },
      { type: "insert", text: "six (6)" },
    ]);
  });

  it("measures redline size in words", () => {
    expect(redlineSize("gives ninety (90) days", "gives thirty (30) days")).toBe(4);
    expect(redlineSize("same", "same")).toBe(0);
  });
});

describe("docx writer and reader", () => {
  it("writes tracked changes that read back as original and final", async () => {
    const bytes = await writeDocx({
      title: "Master Services Agreement",
      subtitle: "Kestrel Systems and Northstar",
      author: "Redline Loop agent",
      date: "2026-12-16T00:00:00Z",
      clauses: [
        { id: "8.1", heading: "Limitation of Liability", before: "Each party's aggregate liability shall be unlimited.", after: "Each party's aggregate liability shall not exceed the fees paid in the preceding twelve (12) months.", comment: "From Northstar memory N-01" },
        { id: "10.2", heading: "Term and Renewal", before: "This Agreement renews automatically for one year.", after: "This Agreement renews automatically for one year." },
      ],
    });
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(["word/document.xml", "word/comments.xml", "word/settings.xml", "[Content_Types].xml"]));
    expect(await zip.file("word/settings.xml")!.async("string")).toContain("<w:trackRevisions/>");
    expect(await zip.file("word/comments.xml")!.async("string")).toContain("From Northstar memory N-01");

    const parsed = await parseDocx(bytes);
    expect(parsed.authors).toEqual(["Redline Loop agent"]);
    const views = clauseViews(parsed, (a) => a === "Redline Loop agent");
    expect(views.title).toBe("Master Services Agreement");
    expect(views.original.map((c) => c.id)).toEqual(["8.1", "10.2"]);
    expect(views.original[0].text).toBe("Each party's aggregate liability shall be unlimited.");
    expect(views.final[0].text).toBe("Each party's aggregate liability shall not exceed the fees paid in the preceding twelve (12) months.");
    expect(views.agent[0].text).toBe(views.final[0].text);
    expect(views.final[1].heading).toBe("Term and Renewal");
  });

  it("separates the agent's revisions from a lawyer's edits inside them", () => {
    // What Word writes when a lawyer, with Track Changes on, replaces "twelve (12)"
    // inside the agent's insertion with "six (6)".
    const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Master Services Agreement</w:t></w:r></w:p>
      <w:p>
        <w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">8.1 Limitation of Liability. </w:t></w:r>
        <w:r><w:t xml:space="preserve">Each party's aggregate liability shall </w:t></w:r>
        <w:del w:id="1" w:author="Redline Loop agent"><w:r><w:delText>be unlimited</w:delText></w:r></w:del>
        <w:ins w:id="2" w:author="Redline Loop agent"><w:r><w:t xml:space="preserve">not exceed the fees paid in the preceding </w:t></w:r></w:ins>
        <w:ins w:id="3" w:author="Redline Loop agent"><w:del w:id="4" w:author="Jamie Lee"><w:r><w:delText>twelve (12)</w:delText></w:r></w:del></w:ins>
        <w:ins w:id="5" w:author="Jamie Lee"><w:r><w:t>six (6)</w:t></w:r></w:ins>
        <w:ins w:id="6" w:author="Redline Loop agent"><w:r><w:t xml:space="preserve"> months</w:t></w:r></w:ins>
        <w:r><w:t>.</w:t></w:r>
      </w:p></w:body></w:document>`;
    const parsed = parseDocumentXml(xml);
    expect(parsed.authors.sort()).toEqual(["Jamie Lee", "Redline Loop agent"]);
    const v = clauseViews(parsed, (a) => /agent/i.test(a));
    expect(v.original[0].text).toBe("Each party's aggregate liability shall be unlimited.");
    expect(v.agent[0].text).toBe("Each party's aggregate liability shall not exceed the fees paid in the preceding twelve (12) months.");
    expect(v.final[0].text).toBe("Each party's aggregate liability shall not exceed the fees paid in the preceding six (6) months.");
  });

  it("splits clause numbers and headings", () => {
    expect(splitClausePrefix("9.1 Limitation of Liability. Each party...")).toEqual({ id: "9.1", heading: "Limitation of Liability", body: "Each party..." });
    expect(splitClausePrefix("Section 4. Fees and Payment. Customer shall pay.")).toEqual({ id: "4", heading: "Fees and Payment", body: "Customer shall pay." });
    expect(splitClausePrefix("This paragraph has no number.")).toBeNull();
  });
});
