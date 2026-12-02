import { describe, expect, it } from "vitest";
import { makePseudonymizer } from "./pseudonym";

const people = [
  { id: "b", name: "أحمد عبدالله البراك" },
  { id: "a", name: "مؤيد محمد القريني" },
  { id: "c", name: "أحمد يحيى الزهراني" },
];

describe("pseudonymizer", () => {
  const p = makePseudonymizer(people);

  it("gives the same code to the same person, by id order", () => {
    expect(p.codeOf("a")).toBe("T1");
    expect(p.codeOf("b")).toBe("T2");
    expect(p.codeOf("c")).toBe("T3");
  });

  it("hides full and short names", () => {
    expect(p.encode("كم مسائلة على مؤيد محمد القريني؟")).toBe("كم مسائلة على T1؟");
    expect(p.encode("وش وضع مؤيد القريني")).toBe("وش وضع T1");
    expect(p.encode("أحمد عبدالله البراك وأحمد يحيى الزهراني")).toBe("T2 وT3".replace("وT3", "و" + "T3"));
  });

  it("does not touch a first name alone, and spelling variants still match", () => {
    expect(p.encode("أحمد")).toBe("أحمد");
    expect(p.encode("مويد محمد القريني")).toBe("مويد محمد القريني"); // a different name, not guessed
    expect(p.encode("مُؤيد  محمد   القريني")).toBe("T1");
  });

  it("turns codes back into names, leaving unknown codes alone", () => {
    expect(p.decode("T1 تأخر، و T3 لا، T99 مجهول")).toBe("مؤيد محمد القريني تأخر، و أحمد يحيى الزهراني لا، T99 مجهول");
  });

  it("resolves a code, a full name or a short name", () => {
    expect(p.resolve("T2")).toBe("T2");
    expect(p.resolve("أحمد يحيى الزهراني")).toBe("T3");
    expect(p.resolve("مؤيد القريني")).toBe("T1");
    expect(p.resolve("غير موجود")).toBeNull();
    expect(p.idOf("T3")).toBe("c");
  });
});
