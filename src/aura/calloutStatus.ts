export enum AuraCalloutStatus {
  Created = "created",
  ResponderDispatched = "Responder Dispatched",
  ResponderArrived = "Responder Arrived",
  ResponderCompleted = "Responder Completed",
  ResponderCancelled = "Responder Cancelled",
  Closed = "closed",
}

// Statuses the poller stops tracking (getOpenAuraCallouts filters them out). Responder Completed counts:
// the only transition after it is administrative closure on Aura's side, not worth polling for.
export const TERMINAL_AURA_STATUSES: string[] = [
  AuraCalloutStatus.Closed,
  AuraCalloutStatus.ResponderCancelled,
  AuraCalloutStatus.ResponderCompleted,
];

export function auraStatusReviewLog(calloutTag: string, newStatus: string, oldStatus?: string | null): string {
  switch (newStatus) {
    case AuraCalloutStatus.Created:
      return `AURA callout (#${calloutTag}) created, waiting for dispatch.`;
    case AuraCalloutStatus.ResponderDispatched:
      return `Responder dispatched for AURA callout (#${calloutTag}).`;
    case AuraCalloutStatus.ResponderArrived:
      return `Responder arrived for AURA callout (#${calloutTag}).`;
    case AuraCalloutStatus.ResponderCompleted:
      return `Responder completed for AURA callout (#${calloutTag}).`;
    case AuraCalloutStatus.ResponderCancelled:
      return `Responder cancelled for AURA callout (#${calloutTag}).`;
    case AuraCalloutStatus.Closed:
      return `AURA callout (#${calloutTag}) closed.`;
    default:
      return `AURA callout (#${calloutTag}) status: ${oldStatus ?? "none"} -> ${newStatus}.`;
  }
}
