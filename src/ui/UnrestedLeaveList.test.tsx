import { fireEvent, render, screen } from "@testing-library/react";
import { LeaveUnit } from "../domain/leave";
import { loadTestData } from "../demo/test-data";
import { submitRequest } from "../usecases/requests";
import { createTestDependencies } from "../usecases/test-dependencies";
import { UnrestedLeaveList } from "./UnrestedLeaveList";

it("AC-E50 開くと、休んだことにならない休暇を、人と日と種類とわけで出す。無い時は無いと出す", async () => {
  const now = "2026-12-10T00:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  const { container } = render(
    <UnrestedLeaveList dependencies={dependencies} />,
  );
  const details = container.querySelector("details")!;
  const toggle = (open: boolean) => {
    details.open = open;
    fireEvent(details, new Event("toggle"));
  };
  toggle(true);
  expect(
    screen.getByText("休んだことにならない休暇の日はありません。"),
  ).toBeTruthy();

  toggle(false);
  const request = submitRequest(dependencies, {
    applicantId: "E004",
    kind: "leave",
    targetDate: "2026-12-21",
    reason: "私用",
    correctedPunch: undefined,
    leave: { typeId: "annual", unit: LeaveUnit.full },
  });
  // 前の版で、日曜に承認された年次有給休暇
  dependencies.repositories.requests.save({
    ...request,
    status: "approved",
    targetDate: "2026-12-20",
  });
  toggle(true);
  expect(screen.getByText(/E004/).textContent).toContain(
    "（E004）：2026-12-20（年次有給休暇）、休日",
  );
});
