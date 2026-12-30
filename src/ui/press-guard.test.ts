import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ignoreRepeatedPress } from "./press-guard";

describe("閉じた直後の、同じ所の続けて押し（AC-K107）", () => {
  let pressed = 0;
  const button = document.createElement("button");
  const press = (clientX: number, clientY: number, detail = 1) =>
    button.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        detail,
      }),
    );
  beforeEach(() => {
    vi.useFakeTimers();
    pressed = 0;
    button.onclick = () => {
      pressed += 1;
    };
    document.body.append(button);
  });
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
    button.remove();
  });

  it("近くは受けず、押し続ける間は延び、2秒空けば受ける", () => {
    ignoreRepeatedPress({ clientX: 100, clientY: 100, detail: 1 });
    press(100, 100);
    vi.advanceTimersByTime(1500);
    press(110, 90);
    vi.advanceTimersByTime(1500);
    press(100, 100);
    expect(pressed).toBe(0);
    vi.advanceTimersByTime(2000);
    press(100, 100);
    expect(pressed).toBe(1);
  });

  it("ほかの所はすぐに受け、その後は同じ所も受ける", () => {
    ignoreRepeatedPress({ clientX: 100, clientY: 100, detail: 1 });
    press(200, 100);
    press(100, 100);
    expect(pressed).toBe(2);
  });

  it("マウスを動かして戻した時は受ける", () => {
    ignoreRepeatedPress({ clientX: 100, clientY: 100, detail: 1 });
    window.dispatchEvent(
      new MouseEvent("mousemove", { clientX: 300, clientY: 300 }),
    );
    press(100, 100);
    expect(pressed).toBe(1);
  });

  it("キーボードで押した時は、いつでも受ける", () => {
    ignoreRepeatedPress({ clientX: 100, clientY: 100, detail: 1 });
    press(0, 0, 0);
    expect(pressed).toBe(1);
    ignoreRepeatedPress({ clientX: 0, clientY: 0, detail: 0 });
    press(0, 0);
    expect(pressed).toBe(2);
  });
});
