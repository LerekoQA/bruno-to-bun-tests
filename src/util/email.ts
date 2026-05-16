import { sgMail } from "../sendgrid";
import { SENDER_EMAIL } from "../sendgrid/constants";

type ShareEmailParams = {
  imageBuffer: Buffer;
  note?: string;
  recipients: string[];
  eventLink: string;
  user: { firstName: string; lastName: string; email?: string };
  event: { siteName: string; sensorHumanName: string; sensorIdStr: string };
};

type DynDnsConfigEmailParams = {
  recipients: string[];
  siteName: string;
  fqdn: string;
  ddnsUsername: string;
  ddnsPassword: string;
};

export async function emailAnnotatedEvent({ imageBuffer, note, recipients, eventLink, user, event }: ShareEmailParams): Promise<void> {
  const sharerLabel = `${user.firstName} ${user.lastName} (${user.email})`;

  const text = [
    `${sharerLabel} shared an annotated event with you.`,
    "",
    `Site Name: ${event.siteName}`,
    `Camera: ${event.sensorHumanName} (${event.sensorIdStr})`,
    "",
    ...(note ? [`Note: ${note}`, ""] : []),
    `View event: ${eventLink}`,
  ].join("\n");

  const e = Bun.escapeHTML;
  const html = `
    <p><strong>${e(sharerLabel)}</strong> shared an annotated event with you.</p>
    <p><strong>Site Name:</strong> ${e(event.siteName)}</p>
    <p><strong>Camera:</strong> ${e(event.sensorHumanName)} (${e(event.sensorIdStr)})</p>
    ${note ? `<p><strong>Note:</strong> ${e(note)}</p>` : ""}
    <p><a href="${eventLink}">View Event</a></p>
  `.trim();

  await sgMail.send({
    to: recipients,
    from: SENDER_EMAIL,
    subject: "DeepAlert — Security Event Shared With You",
    text,
    html,
    attachments: [
      {
        content: imageBuffer.toString("base64"),
        filename: "event.png",
        type: "image/png",
        disposition: "attachment",
      },
    ],
  });
}

export async function sendDynDnsConfig({ recipients, siteName, fqdn, ddnsUsername, ddnsPassword }: DynDnsConfigEmailParams): Promise<void> {
  const text = [
    `Your DynDNS configuration for site "${siteName}" has been provisioned.`,
    "",
    `Hostname: ${fqdn}`,
    `Username: ${ddnsUsername}`,
    `Password: ${ddnsPassword}`,
    "",
    "Use these credentials to configure your DDNS client.",
  ].join("\n");

  const e = Bun.escapeHTML;
  const html = `
    <p>Your DynDNS configuration for site <strong>${e(siteName)}</strong> has been provisioned.</p>
    <table>
      <tr><td><strong>Hostname</strong></td><td>${e(fqdn)}</td></tr>
      <tr><td><strong>Username</strong></td><td>${e(ddnsUsername)}</td></tr>
      <tr><td><strong>Password</strong></td><td>${e(ddnsPassword)}</td></tr>
    </table>
    <p>Use these credentials to configure your DDNS client.</p>
  `.trim();

  await sgMail.send({
    to: recipients,
    from: SENDER_EMAIL,
    subject: `DeepAlert — DynDNS Configuration for ${siteName}`,
    text,
    html,
  });
}
