import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deriveSigningKey,
  SESSION_MAX_AGE_SECONDS,
  signSessionToken,
  verifyPasswordWithExpected,
  verifySessionTokenWithKey,
} from "../src/lib/auth-core.ts";

test("verifyPasswordWithExpected valida senha exata e rejeita senha vazia ou divergente", () => {
  assert.equal(verifyPasswordWithExpected("minha-senha-123", "minha-senha-123"), true);
  assert.equal(verifyPasswordWithExpected("minha-senha-12", "minha-senha-123"), false);
  assert.equal(verifyPasswordWithExpected("minha-senha-1234", "minha-senha-123"), false);
  assert.equal(verifyPasswordWithExpected("", "minha-senha-123"), false);
  assert.equal(verifyPasswordWithExpected("", ""), false);
  assert.equal(verifyPasswordWithExpected("qualquer", ""), false);
});

test("signSessionToken e verifySessionTokenWithKey validam assinatura, expiração e rotação", () => {
  const key = deriveSigningKey("segredo-prod");
  const now = 1_800_000_000_000;
  const { token, maxAgeSeconds } = signSessionToken(key, now);

  assert.equal(maxAgeSeconds, SESSION_MAX_AGE_SECONDS);
  assert.equal(verifySessionTokenWithKey(token, key, now + 1000), true);

  // Token adulterado
  const tampered = token.slice(0, -1) + (token.endsWith("a") ? "b" : "a");
  assert.equal(verifySessionTokenWithKey(tampered, key, now + 1000), false);
  assert.equal(verifySessionTokenWithKey("invalido", key, now), false);
  assert.equal(verifySessionTokenWithKey(undefined, key, now), false);

  // Token expirado
  const afterExpiry = now + (SESSION_MAX_AGE_SECONDS + 5) * 1000;
  assert.equal(verifySessionTokenWithKey(token, key, afterExpiry), false);

  // Troca de senha ou segredo invalida sessões anteriores
  const rotatedKey = deriveSigningKey("nova-senha-prod");
  assert.equal(verifySessionTokenWithKey(token, rotatedKey, now + 1000), false);

  const secretOverrideKey = deriveSigningKey("segredo-prod", "custom-secret");
  assert.equal(verifySessionTokenWithKey(token, secretOverrideKey, now + 1000), false);
});
