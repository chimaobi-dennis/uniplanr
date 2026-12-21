import { selectModule } from "../_shared/select";
import { createNotificationsFake } from "./fake";
import { createNotificationsReal } from "./real";
export type { NotificationsApi } from "./api";
export { createNotificationsFake } from "./fake";

export const getNotifications = selectModule("notifications", { fake: () => createNotificationsFake(), real: createNotificationsReal });
