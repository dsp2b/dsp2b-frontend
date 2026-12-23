import type { Prisma, user } from "@prisma/client";

// 可以给任何访客看的用户字段。邮箱只能给本人，密码哈希不给任何人
export const PUBLIC_USER_FIELDS = [
  "id",
  "username",
  "avatar",
  "description",
  "createtime",
] as const;

export type PublicUserRow = Pick<user, (typeof PUBLIC_USER_FIELDS)[number]>;

export type PublicUser = PublicUserRow;

// 查询用户公开资料时用它，密码和邮箱根本不会从库里读出来
export const PUBLIC_USER_SELECT = {
  id: true,
  username: true,
  avatar: true,
  description: true,
  createtime: true,
} as const satisfies Prisma.userSelect;

// 已经读出整行（例如为了核对密码）时用它，只留下公开字段
export function toPublicUser(row: PublicUserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    avatar: row.avatar,
    description: row.description,
    createtime: row.createtime,
  };
}
