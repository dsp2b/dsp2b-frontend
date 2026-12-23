import { createContext } from "react";
import { UserAuth } from "./services/user.server.ts";

export type UserContextData = {
  user?: UserAuth;
  locale?: string;
};

export const UserContext = createContext<UserContextData>({});
