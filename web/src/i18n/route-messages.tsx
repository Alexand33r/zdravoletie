import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";

import { pickMessages, ROUTE_MESSAGES, type MessageRoute, type MessageTree } from "./client-messages";
import { MergedMessages } from "./merged-messages";

/** Gives the client components of one route the messages they read. */
export async function RouteMessages({ route, children }: { route: MessageRoute; children: ReactNode }) {
  const messages = (await getMessages()) as MessageTree;
  return <MergedMessages messages={pickMessages(messages, ROUTE_MESSAGES[route])}>{children}</MergedMessages>;
}
