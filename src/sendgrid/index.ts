import sgMail from "@sendgrid/mail";
import sgClient from "@sendgrid/client";

import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "SENDGRID-CLIENT" });

sgClient.setApiKey(process.env.DA_SENDGRID_API_KEY);
sgClient.setDataResidency("eu");
sgMail.setClient(sgClient);

logger.info("SendGrid client initialized");

export { sgMail };
