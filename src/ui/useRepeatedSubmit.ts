import { useRef } from "react";

/** 続けて押したとみなす、前に押した時からの長さ（ミリ秒）。続けて押す間は延びる。press-guard と同じ */
const quiet = 1000;

/**
 * 送った直後に、同じ中身のまま続けて押された分を見分ける。マウスも、指も、Enter も、押し続けも同じに見る（不具合 D-106）
 * 押した所では見分けない。知らせが出て欄が動くことも、キーボードで押すこともあるため
 * 1つでも中身を変えれば、すぐに送れる
 */
export function useRepeatedSubmit() {
  const sent = useRef<string>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const remember = (content: unknown) => {
    sent.current = JSON.stringify(content);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => (sent.current = undefined), quiet);
  };
  return {
    /** 送れた時に呼ぶ */
    remember,
    /** 続けて押した分か。そうなら、受けない長さを延ばす */
    isRepeated: (content: unknown) => {
      if (sent.current !== JSON.stringify(content)) return false;
      remember(content);
      return true;
    },
  };
}
