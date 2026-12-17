import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import { RELEASE } from "../src/ui/menu/release";

describe("sürüm bilgisi", () => {
  it("ana menüdeki sürüm package.json ile aynı", () => {
    expect(pkg.version.startsWith(`${RELEASE.version}.`), `package.json ${pkg.version}, menü ${RELEASE.version}`).toBe(true);
  });

  it("0.N sürümü N. aşamadır", () => {
    expect(RELEASE.version).toBe(`0.${RELEASE.phase}`);
  });
});
