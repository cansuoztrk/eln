import { TreeKind, type TreeKindId } from "../../game/world/terrain";
import { ModelBuilder } from "../buildings/kit";
import { lin, type RGB } from "../palette";

const TRUNK = lin("#7a5a3c");
const TRUNK_DARK = lin("#5e4530");
const LEAF = lin("#4e9a3f");
const LEAF_LIGHT = lin("#6cb54b");
const PINE = lin("#2f6e3d");
const PINE_LIGHT = lin("#3f8248");
const PALM = lin("#5aa83f");
const PALM_TRUNK = lin("#9a7b54");
const CYPRESS = lin("#2f5f37");
const OLIVE = lin("#8ba06a");
const OLIVE_DARK = lin("#6f8754");
const BUSH = lin("#4f8f3c");

function frond(b: ModelBuilder, x: number, y: number, z: number, angle: number, len: number, col: RGB): void {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const mid: [number, number, number] = [x + ca * len * 0.5, y + 0.03, z + sa * len * 0.5];
  const tip: [number, number, number] = [x + ca * len, y - len * 0.45, z + sa * len];
  const wx = -sa * len * 0.16;
  const wz = ca * len * 0.16;
  const l: [number, number, number] = [mid[0] + wx, mid[1] - 0.02, mid[2] + wz];
  const r: [number, number, number] = [mid[0] - wx, mid[1] - 0.02, mid[2] - wz];
  const base: [number, number, number] = [x, y, z];
  const dark: RGB = [col[0] * 0.8, col[1] * 0.8, col[2] * 0.8];
  b.tri(base, l, mid, [dark, col, col]);
  b.tri(base, mid, r, [dark, col, col]);
  b.tri(mid, l, tip, col);
  b.tri(mid, tip, r, col);
}

/** Bir ağacı kurucuya ekler. (x, y, z) gövde tabanı, s ölçek. */
export function buildTree(b: ModelBuilder, kind: TreeKindId, x: number, y: number, z: number, s = 1): void {
  switch (kind) {
    case TreeKind.Broadleaf:
      b.cylinder(x, y, z, 0.034 * s, 0.22 * s, 5, TRUNK, { r2: 0.026 * s, capTop: false });
      b.sphere(x, y + 0.34 * s, z, 0.17 * s, 7, 4, LEAF, { sy: 0.88 });
      b.sphere(x + 0.06 * s, y + 0.44 * s, z + 0.03 * s, 0.11 * s, 6, 3, LEAF_LIGHT, { sy: 0.9 });
      break;
    case TreeKind.Pine:
      b.cylinder(x, y, z, 0.03 * s, 0.14 * s, 5, TRUNK_DARK, { capTop: false });
      b.cone(x, y + 0.09 * s, z, 0.17 * s, 0.27 * s, 7, PINE);
      b.cone(x, y + 0.25 * s, z, 0.13 * s, 0.23 * s, 7, PINE_LIGHT);
      b.cone(x, y + 0.4 * s, z, 0.085 * s, 0.21 * s, 7, PINE);
      break;
    case TreeKind.Palm: {
      let px = x;
      const pz = z;
      let py = y;
      const lean = 0.035 * s;
      for (let i = 0; i < 4; i++) {
        const h = 0.12 * s;
        b.cylinder(px, py, pz, (0.03 - i * 0.003) * s, h, 5, PALM_TRUNK, { r2: (0.027 - i * 0.003) * s, capTop: false });
        px += lean * (i * 0.4);
        py += h;
      }
      for (let k = 0; k < 7; k++) frond(b, px, py, pz, (k / 7) * Math.PI * 2 + 0.3, 0.3 * s, PALM);
      b.sphere(px, py, pz, 0.035 * s, 5, 3, PALM_TRUNK);
      break;
    }
    case TreeKind.Cypress:
      b.cylinder(x, y, z, 0.025 * s, 0.07 * s, 5, TRUNK_DARK, { capTop: false });
      b.sphere(x, y + 0.36 * s, z, 0.13 * s, 7, 5, CYPRESS, { sy: 2.4, sx: 0.62 });
      break;
    case TreeKind.Olive:
      b.cylinder(x, y, z, 0.04 * s, 0.12 * s, 5, TRUNK, { r2: 0.03 * s, capTop: false });
      b.cylinder(x + 0.02 * s, y + 0.1 * s, z, 0.03 * s, 0.08 * s, 5, TRUNK, { capTop: false });
      b.sphere(x, y + 0.24 * s, z, 0.17 * s, 7, 4, OLIVE, { sy: 0.62, sx: 1.18 });
      b.sphere(x - 0.07 * s, y + 0.28 * s, z + 0.05 * s, 0.09 * s, 6, 3, OLIVE_DARK, { sy: 0.7 });
      break;
    case TreeKind.Bush:
    default:
      b.sphere(x, y + 0.05 * s, z, 0.11 * s, 6, 3, BUSH, { sy: 0.72, phiMax: Math.PI * 0.62 });
      b.sphere(x + 0.07 * s, y + 0.04 * s, z - 0.04 * s, 0.07 * s, 5, 3, LEAF_LIGHT, { sy: 0.8, phiMax: Math.PI * 0.62 });
      break;
  }
}
