export type PreviousAppointmentState = {
  status: string;
  deposit_status: string;
  customer_notes: string | null;
};
export type AppointmentActionPlan =
  | { error: string; status: number }
  | { update: Record<string, string>; filters: Record<string, string> };
export function buildAppointmentActionPlan(
  action: string,
  previous: PreviousAppointmentState
): AppointmentActionPlan;
