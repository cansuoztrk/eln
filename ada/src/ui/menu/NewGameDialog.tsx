import { useEffect, useRef, useState } from "react";
import { randomSeed } from "../../game/core/rng";
import { DIFFICULTIES, type DifficultyId } from "../../game/economy/balance";
import { formatMoney } from "../../game/economy/economy";
import type { Game } from "../../game/game";
import { MAP_SIZES, type MapSizeId } from "../../game/world/generator";
import { ISLAND_NAMES } from "../../game/world/names";
import { BIOME_NAMES } from "../../game/world/terrain";
import { session } from "../../session/GameSession";
import { generateGame } from "../../session/generate";
import { closeDialog } from "../../store/ui";
import { Dialog } from "../common/Dialog";
import { Icon } from "../common/icons";
import { drawMap, mapTransform, worldToMap, WorldMapImage } from "../map/worldMap";

const PREVIEW = 300;

function suggestName(): string {
  const n = ISLAND_NAMES[Math.floor(Math.random() * ISLAND_NAMES.length)];
  return `${n} Takımadası`;
}

export function NewGameDialog() {
  const [name, setName] = useState(suggestName);
  const [seed, setSeed] = useState(randomSeed);
  const [size, setSize] = useState<MapSizeId>("medium");
  const [difficulty, setDifficulty] = useState<DifficultyId>("balanced");
  const [preview, setPreview] = useState<{ key: string; game: Game } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const key = `${seed}:${size}`;
  const ready = preview?.key === key;

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      generateGame({ name: "önizleme", seed, size, difficulty: "balanced" })
        .then((game) => {
          if (alive) {
            setPreview({ key: `${seed}:${size}`, game });
            setError(null);
          }
        })
        .catch((err: unknown) => {
          if (alive) setError(err instanceof Error ? err.message : "Harita üretilemedi.");
        });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [seed, size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !preview) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = PREVIEW * dpr;
    canvas.height = PREVIEW * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const world = preview.game.world;
    const t = mapTransform(world, PREVIEW, Math.PI / 4, 1.0);
    drawMap(ctx, new WorldMapImage(world).canvas, t);
    // Başlangıç adası işareti
    const start = world.regions.find((r) => r.isStart);
    if (start) {
      const [mx, my] = worldToMap(t, start.cx, start.cz);
      ctx.beginPath();
      ctx.arc(mx, my, 9, 0, Math.PI * 2);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffd166";
      ctx.fill();
    }
  }, [preview]);

  const world = ready ? preview.game.world : null;
  const start = world?.regions.find((r) => r.isStart);
  const diff = DIFFICULTIES[difficulty];

  const begin = async () => {
    if (!ready || starting) return;
    setStarting(true);
    closeDialog("newGame");
    await session.startNewGame(preview.game, name, difficulty);
  };

  return (
    <Dialog
      id="newGame"
      title="Yeni takımada"
      eyebrow="New game"
      wide
      footer={
        <>
          <button type="button" className="btn" onClick={() => closeDialog("newGame")}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void begin()} disabled={!ready || starting} data-testid="start-game">
            <Icon name="play" />
            {ready ? "Takımadayı kur" : "Harita hazırlanıyor…"}
          </button>
        </>
      }
    >
      <div className="newgame">
        <div className="newgame-form">
          <label className="field">
            <span>Takımadanın adı</span>
            <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void begin()} />
          </label>

          <div className="field">
            <span>Harita tohumu</span>
            <div className="row">
              <input
                inputMode="numeric"
                value={String(seed)}
                onChange={(e) => {
                  const v = Number(e.target.value.replace(/\D/g, "").slice(0, 9));
                  setSeed(Number.isFinite(v) ? v : 0);
                }}
                aria-label="Harita tohumu"
              />
              <button type="button" className="btn" onClick={() => setSeed(randomSeed())} title="Başka bir harita">
                <Icon name="dice" />
                Başka harita
              </button>
            </div>
            <small className="muted">Aynı tohum ve boyut her zaman aynı takımadayı üretir.</small>
          </div>

          <div className="field">
            <span>Harita boyutu</span>
            <div className="segmented">
              {(Object.keys(MAP_SIZES) as MapSizeId[]).map((id) => (
                <button key={id} type="button" className={size === id ? "on" : ""} onClick={() => setSize(id)} aria-pressed={size === id}>
                  {MAP_SIZES[id].label}
                  <small>
                    {MAP_SIZES[id].tiles}×{MAP_SIZES[id].tiles}
                  </small>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span>Zorluk</span>
            <div className="choice-list">
              {(Object.keys(DIFFICULTIES) as DifficultyId[]).map((id) => {
                const d = DIFFICULTIES[id];
                return (
                  <button key={id} type="button" className={`choice${difficulty === id ? " on" : ""}`} onClick={() => setDifficulty(id)} aria-pressed={difficulty === id}>
                    <strong>{d.name}</strong>
                    <span>{d.unlimited ? "Sınırsız bütçe" : `Başlangıç: ${formatMoney(d.money)}`}</span>
                    <small>{d.description}</small>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="newgame-preview">
          <div className={`map-preview${ready ? "" : " loading"}`}>
            <canvas ref={canvasRef} style={{ width: PREVIEW, height: PREVIEW }} aria-label="Takımada önizlemesi" />
            {!ready && !error && <div className="map-preview-note">Harita hazırlanıyor…</div>}
            {error && <div className="map-preview-note error">{error}</div>}
          </div>
          {world && (
            <ul className="facts">
              <li>
                <span>Adalar</span>
                <strong>{world.regions.length}</strong>
              </li>
              <li>
                <span>Başlangıç adası</span>
                <strong>
                  {start?.name} · {start ? BIOME_NAMES[start.biome] : ""}
                </strong>
              </li>
              <li>
                <span>Bütçe</span>
                <strong>{diff.unlimited ? "Sınırsız" : formatMoney(diff.money)}</strong>
              </li>
            </ul>
          )}
          <p className="muted small">Önce başlangıç adası senindir. Diğer adaları bütçen yettikçe keşfedip yerleşime açarsın.</p>
        </div>
      </div>
    </Dialog>
  );
}
