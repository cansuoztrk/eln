import { describe, expect, it } from "vitest";
import { TIME } from "../src/game/sim/balance";
import {
  dateParts,
  daysInMonth,
  formatDateLong,
  formatDateNumeric,
  formatTime,
  minutesToMonthEnd,
  monthIndex,
  monthStart,
  MINUTES_PER_DAY,
} from "../src/game/sim/calendar";
import { TimeSystem } from "../src/game/sim/TimeSystem";
import { flatGame } from "./helpers";

describe("takvim", () => {
  it("01.01.2026 00:00'dan başlar ve gerçek takvimi izler", () => {
    expect(formatDateNumeric(0)).toBe("01.01.2026");
    expect(formatTime(0)).toBe("00:00");
    expect(dateParts(0)).toMatchObject({ year: 2026, month: 0, day: 1, hour: 0, minute: 0, weekday: 3 });
    expect(daysInMonth(2026, 1)).toBe(28);
    expect(daysInMonth(2028, 1)).toBe(29);
    expect(formatDateLong(monthStart(2026, 2))).toBe("1 Mart 2026");
    expect(monthIndex(monthStart(2027, 0))).toBe(12);
    expect(minutesToMonthEnd(0)).toBe(31 * MINUTES_PER_DAY);
    expect(formatTime(8 * 60 + 40)).toBe("08:40");
  });
});

describe("TimeSystem", () => {
  it("duraklatılmışken hiç adım üretmez", () => {
    const t = new TimeSystem(0, 0);
    expect(t.consume(5)).toBe(0);
    t.setSpeed(1);
    t.setSpeed(0);
    expect(t.consume(0.1)).toBe(0);
  });

  it("1× hızda bir oyun günü varsayılan olarak yaklaşık 5 gerçek dakikadır", () => {
    expect(TIME.defaultDaySeconds).toBe(300);
    const t = new TimeSystem(0, 1);
    let steps = 0;
    for (let i = 0; i < 300 * 60; i++) steps += t.consume(1 / 60);
    expect(steps * TIME.stepMinutes).toBeGreaterThanOrEqual(MINUTES_PER_DAY - TIME.stepMinutes);
    expect(steps * TIME.stepMinutes).toBeLessThanOrEqual(MINUTES_PER_DAY);
  });

  it("adım sayısı kare hızından bağımsızdır (sabit adım)", () => {
    const a = new TimeSystem(0, 2);
    const b = new TimeSystem(0, 2);
    let sa = 0;
    let sb = 0;
    for (let i = 0; i < 6000; i++) sa += a.consume(1 / 60);
    for (let i = 0; i < 3000; i++) sb += b.consume(1 / 30);
    expect(Math.abs(sa - sb)).toBeLessThanOrEqual(1);
    const c = new TimeSystem(0, 3);
    let sc = 0;
    for (let i = 0; i < 6000; i++) sc += c.consume(1 / 60);
    expect(sc).toBeGreaterThan(sa);
  });

  it("arka plandan dönen sekme zamanı sıçratmaz", () => {
    const t = new TimeSystem(0, 3);
    // 10 dakikalık bir kare bile en fazla `maxFrameSeconds` kadar sayılır.
    const steps = t.consume(600);
    const most = Math.ceil((TIME.maxFrameSeconds * t.minutesPerSecond * 3) / TIME.stepMinutes);
    expect(steps).toBeLessThanOrEqual(most);
    expect(steps).toBeLessThanOrEqual(TIME.maxStepsPerFrame);
  });

  it("gün uzunluğu ayarlardan değiştirilebilir", () => {
    const t = new TimeSystem(0, 1);
    t.setDaySeconds(60);
    let steps = 0;
    for (let i = 0; i < 60 * 30; i++) steps += t.consume(1 / 30);
    expect(steps * TIME.stepMinutes).toBeGreaterThanOrEqual(MINUTES_PER_DAY - TIME.stepMinutes);
    t.setDaySeconds(-5);
    expect(t.daySeconds).toBe(60);
  });
});

describe("Simülasyon saati", () => {
  it("duraklatılmışken simülasyon ilerlemez", () => {
    const game = flatGame();
    game.sim.setSpeed(0);
    for (let i = 0; i < 100; i++) game.sim.frame(0.1);
    expect(game.sim.time.minutes).toBe(0);
    game.sim.setSpeed(1);
    for (let i = 0; i < 100; i++) game.sim.frame(0.1);
    expect(game.sim.time.minutes).toBeGreaterThan(0);
  });

  it("gün ve ay olayları doğru sırada yayılır", () => {
    const game = flatGame();
    const log: string[] = [];
    game.events.on("dayChanged", (e) => log.push(`day ${formatDateNumeric(e.minutes)}`));
    game.events.on("monthEnded", (e) => log.push(`end ${e.report.year}-${e.report.month + 1}`));
    game.events.on("monthStarted", (e) => log.push(`start ${e.year}-${e.month + 1}`));
    game.sim.advanceDays(31);
    expect(log.length).toBe(33);
    expect(log[0]).toBe("day 02.01.2026");
    expect(log.slice(-3)).toEqual(["end 2026-1", "start 2026-2", "day 01.02.2026"]);
    expect(formatDateNumeric(game.sim.time.minutes)).toBe("01.02.2026");
  });

  it("ay sonu hesabı aynı adımda yayımlanır: duraklatılmış oyunda arayüz bayat kalmaz", () => {
    const game = flatGame();
    const log: string[] = [];
    game.events.on("monthEnded", () => log.push("end"));
    game.events.on("simUpdated", () => log.push(`updated ${game.sim.city.reports.length}`));
    game.events.on("dayChanged", () => log.push("day"));
    game.sim.advanceToNextMonth();
    const tail = log.slice(log.lastIndexOf("end"));
    // Rapor kesildikten sonra, gün olayından önce bir yayın var ve rapor o yayında görünüyor.
    expect(tail).toEqual(["end", "updated 1", "day"]);
    expect(game.sim.city.samples.at(-1)?.t).toBe(game.sim.time.minutes);
  });

  it("saatlik olaylar her oyun saatinde bir kez gelir", () => {
    const game = flatGame();
    let hours = 0;
    game.events.on("hour", () => hours++);
    game.sim.advanceHours(30);
    expect(hours).toBe(30);
    expect(formatTime(game.sim.time.minutes)).toBe("06:00");
  });
});
