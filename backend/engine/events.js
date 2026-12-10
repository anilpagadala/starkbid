import { Outbox } from "../models/outboxSchema.js";
import { Job } from "../models/jobSchema.js";

export function scheduleJob(type, resourceId, nextAttemptAt, session) {
  return Job.create([{ _id: `${type}:${resourceId}`, type, resourceId, nextAttemptAt }], { session });
}

export function auctionEvent(type, auction, at, session, bidEventId) {
  return Outbox.create([{
    eventId: `auction:${auction._id}:${auction.revision}`,
    type,
    nextAttemptAt: at,
    payload: {
      auctionId: auction._id, bidEventId, revision: auction.revision, status: auction.status,
      outcome: auction.outcome, amountMinor: auction.currentBidMinor, bidCount: auction.bidCount, eventAt: at,
    },
  }], { session });
}

export function notificationEvent(notification, resource, recipientId, at, session) {
  const resourceId = resource.bidEventId ?? resource.proofId ?? resource.auctionId;
  const item = {
    eventId: `${notification}:${resourceId}:${recipientId}`,
    type: "notification.requested",
    nextAttemptAt: at,
    payload: { ...resource, notification, recipientId, eventAt: at },
  };
  const events = [item];
  if (notification !== "outbid") events.push({ ...item, eventId: `email:${item.eventId}`, type: "email.requested" });
  return Outbox.create(events, { session, ordered: true });
}
