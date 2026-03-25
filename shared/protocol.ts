// ---- Client → Server ----

export interface AuthMessage {
  type: "auth";
  nick: string;
  password?: string;
}

export interface ChatMessage {
  type: "message";
  text: string;
}

export interface NickMessage {
  type: "nick";
  nick: string;
}

export type ClientMessage = AuthMessage | ChatMessage | NickMessage;

// ---- Server → Client ----

export interface AuthOkMessage {
  type: "auth_ok";
  nick: string;
  users: string[];
}

export interface ErrorMessage {
  type: "error";
  message: string;
}

export interface BroadcastMessage {
  type: "message";
  nick: string;
  text: string;
  ts: number;
}

export interface UserJoinedMessage {
  type: "user_joined";
  nick: string;
}

export interface UserLeftMessage {
  type: "user_left";
  nick: string;
}

export interface NickChangedMessage {
  type: "nick_changed";
  oldNick: string;
  newNick: string;
}

export interface UsersListMessage {
  type: "users";
  users: string[];
}

export interface HistoryMessage {
  type: "history";
  messages: { nick: string; text: string; ts: number }[];
}

export type ServerMessage =
  | AuthOkMessage
  | ErrorMessage
  | BroadcastMessage
  | UserJoinedMessage
  | UserLeftMessage
  | NickChangedMessage
  | UsersListMessage
  | HistoryMessage;
