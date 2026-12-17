import { describe, expect, it } from "vitest";
import { withSuffix } from "../src/game/core/turkish";

describe("sayılara Türkçe ek", () => {
  it("yönelme: okunuşun son kelimesine ve ünlü uyumuna göre", () => {
    const cases: [number, string][] = [
      [0, "0'a"],
      [1, "1'e"],
      [2, "2'ye"],
      [6, "6'ya"],
      [10, "10'a"],
      [20, "20'ye"],
      [40, "40'a"],
      [50, "50'ye"],
      [60, "60'a"],
      [75, "75'e"],
      [80, "80'e"],
      [90, "90'a"],
      [100, "100'e"],
      [1000, "1000'e"],
      [2_000_000, "2000000'a"],
    ];
    for (const [n, want] of cases) expect(withSuffix(n, "dative")).toBe(want);
  });

  it("tamlayan, belirtme, ayrılma ve bulunma ekleri", () => {
    expect(withSuffix(5, "genitive")).toBe("5'in");
    expect(withSuffix(12, "genitive")).toBe("12'nin");
    expect(withSuffix(35, "genitive")).toBe("35'in");
    expect(withSuffix(10, "genitive")).toBe("10'un");
    expect(withSuffix(3, "genitive")).toBe("3'ün");
    expect(withSuffix(30, "accusative")).toBe("30'u");
    expect(withSuffix(7, "accusative")).toBe("7'yi");
    expect(withSuffix(40, "ablative")).toBe("40'tan");
    expect(withSuffix(15, "ablative")).toBe("15'ten");
    expect(withSuffix(9, "ablative")).toBe("9'dan");
    expect(withSuffix(4, "locative")).toBe("4'te");
    expect(withSuffix(2, "locative")).toBe("2'de");
  });

  it("biçimlenmiş metinle birlikte kullanılabilir", () => {
    expect(withSuffix(1500, "dative", "1.500")).toBe("1.500'e");
  });
});
