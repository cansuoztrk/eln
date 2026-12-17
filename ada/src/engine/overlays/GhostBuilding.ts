import * as THREE from "three";
import type { BuildingDef } from "../../game/catalog/buildings";
import type { World } from "../../game/world/world";
import { createBuildingMaterial, createBuildingUniforms, type BuildingUniforms } from "../buildings/buildingMaterial";
import { buildModel, type ModelPlacement } from "../buildings/models";
import type { SharedUniforms } from "../shared";

export type GhostState = "ok" | "blocked" | "unaffordable";

const TINTS: Record<GhostState, string> = {
  ok: "#5fe3b0",
  blocked: "#ff6b5b",
  unaffordable: "#ffb347",
};

/** Yerleştirme önizlemesi: kurulacak yapının yarı saydam, renklendirilmiş hâli. */
export class GhostBuilding {
  readonly mesh: THREE.Mesh;
  private readonly uniforms: BuildingUniforms;
  private key = "";
  private readonly world: World;

  constructor(world: World, shared: SharedUniforms) {
    this.world = world;
    this.uniforms = createBuildingUniforms();
    const material = createBuildingMaterial(shared, this.uniforms, { ghost: true });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
    this.mesh.frustumCulled = false;
  }

  show(def: BuildingDef, p: ModelPlacement, state: GhostState): void {
    this.uniforms.uGhostTint.value.set(TINTS[state]);
    const key = `${def.id}|${p.x}|${p.z}|${p.rot}|${p.level}|${p.seed}|${p.baseHeight.toFixed(3)}`;
    if (key !== this.key) {
      this.key = key;
      const origin = { x: p.x, y: p.baseHeight, z: p.z };
      const model = buildModel(def, p, this.world, origin);
      const g = model.toGeometry();
      const n = model.vertexCount;
      g.setAttribute("aBid", new THREE.Float32BufferAttribute(new Float32Array(n).fill(-1), 1));
      const bld = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) bld[i * 2] = -1000;
      g.setAttribute("aBuild", new THREE.Float32BufferAttribute(bld, 2));
      const old = this.mesh.geometry;
      this.mesh.geometry = g;
      old.dispose();
      this.mesh.position.set(origin.x, origin.y, origin.z);
    }
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
