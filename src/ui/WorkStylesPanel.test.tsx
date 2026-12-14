import { render, screen } from "@testing-library/react";
import { useFieldErrors } from "./field-error";
import { PatternsEditor } from "./WorkStylesPanel";

function Harness({ maxHours }: { maxHours: number }) {
  const { fieldProps } = useFieldErrors();
  return (
    <PatternsEditor
      patterns={[]}
      onChange={() => {}}
      fieldProps={fieldProps}
      maxHours={maxHours}
    />
  );
}

describe("勤務パターンの説明の上限", () => {
  it("AC-B05 シフトの勤務パターンは8時間までと出す", () => {
    render(<Harness maxHours={8} />);
    expect(screen.getByText(/休憩を引いた時間で、8時間までです/)).toBeTruthy();
  });

  it("AC-B16 L-13 1か月単位の変形の勤務パターンは16時間までと出す", () => {
    render(<Harness maxHours={16} />);
    expect(screen.getByText(/休憩を引いた時間で、16時間までです/)).toBeTruthy();
  });
});
