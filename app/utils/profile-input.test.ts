import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  MAX_DESCRIPTION_LENGTH,
  isAvatarKey,
  validatePasswordInput,
  validateProfileInput,
} from "./profile-input.ts";

test("profile description: absent is a no-op, 200 characters is the limit", () => {
  assert.deepEqual(validateProfileInput({}), { ok: true });
  assert.deepEqual(validateProfileInput({ description: undefined }), { ok: true });
  assert.deepEqual(validateProfileInput({ description: "" }), {
    ok: true,
    description: "",
  });
  const max = "字".repeat(MAX_DESCRIPTION_LENGTH);
  assert.equal(MAX_DESCRIPTION_LENGTH, 200);
  assert.deepEqual(validateProfileInput({ description: max }), {
    ok: true,
    description: max,
  });
  assert.deepEqual(validateProfileInput({ description: max + "字" }), {
    ok: false,
    error: "description_too_long",
  });
  assert.deepEqual(validateProfileInput({ description: 123 }), {
    ok: false,
    error: "description_invalid",
  });
});

test("avatar key only accepts what the upload route produces", () => {
  for (const ext of ["jpg", "png", "gif"]) {
    assert.equal(isAvatarKey(`images/avatar/${randomUUID()}.${ext}`), true);
  }
  const id = "661f0a0b0c0d0e0f0a0b0c0d";
  for (const bad of [
    "",
    "images/avatar/.png",
    `images/avatar/${id}.webp`,
    `images/avatar/${id}.PNG`,
    `images/avATAR/${id}.png`,
    `images/blueprint/${randomUUID()}.png`,
    `images/avatar/${randomUUID()}.png/`,
    `images/avatar/../${randomUUID()}.png`,
    `images/avatar/${randomUUID()}.png?x=1`,
    `/dsp2b/images/avatar/${randomUUID()}.png`,
    `https://evil.example/images/avatar/${randomUUID()}.png`,
    `//evil.example/images/avatar/${randomUUID()}.png`,
    ` images/avatar/${randomUUID()}.png`,
    `images/avatar/${randomUUID()}.png\n`,
    `images/avatar/not-a-uuid.png`,
    `images/avatar/${id}.png/extra`,
    null,
    undefined,
    123,
    {},
  ]) {
    assert.equal(isAvatarKey(bad), false, String(bad));
  }
});


test("password input: current only required when the account has a password", () => {
  assert.deepEqual(
    validatePasswordInput(
      { password: "OldPassw0rd", new_password: "NewPassw0rd" },
      true
    ),
    {
      ok: true,
      currentPassword: "OldPassw0rd",
      newPassword: "NewPassw0rd",
    }
  );
  assert.deepEqual(
    validatePasswordInput({ new_password: "NewPassw0rd" }, false),
    {
      ok: true,
      currentPassword: "",
      newPassword: "NewPassw0rd",
    }
  );
  assert.deepEqual(
    validatePasswordInput(
      { password: "", new_password: "NewPassw0rd" },
      true
    ),
    { ok: false, fieldErrors: { password: "current_required" } }
  );
  assert.deepEqual(
    validatePasswordInput({ new_password: "short1" }, false),
    { ok: false, fieldErrors: { new_password: "new_too_simple" } }
  );
  assert.deepEqual(
    validatePasswordInput({ password: "", new_password: "" }, true),
    {
      ok: false,
      fieldErrors: {
        password: "current_required",
        new_password: "new_required",
      },
    }
  );
  assert.deepEqual(
    validatePasswordInput({ new_password: 123 }, false),
    { ok: false, fieldErrors: { new_password: "new_required" } }
  );
  // 密码不裁剪空格，空格也是密码的一部分
  assert.deepEqual(
    validatePasswordInput({ new_password: " Abcdefg1" }, false),
    { ok: true, currentPassword: "", newPassword: " Abcdefg1" }
  );
});
