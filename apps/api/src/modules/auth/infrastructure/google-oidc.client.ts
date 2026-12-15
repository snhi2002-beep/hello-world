import * as oidc from "openid-client";
import { z } from "zod";
import { env } from "../../../config/env.js";
import { AppError } from "../../../shared/errors/app-error.js";
import type { GoogleIdentity, GoogleOidcPort } from "../domain/auth.types.js";

const googleClaimsSchema = z.object({
  sub: z.string().min(1),
  email: z.email(),
  email_verified: z.literal(true),
  name: z.string().optional(),
  picture: z.url().optional()
});

export class GoogleOidcClient implements GoogleOidcPort {
  private configuration: Promise<oidc.Configuration> | undefined;

  private getConfiguration(): Promise<oidc.Configuration> {
    this.configuration ??= oidc.discovery(
      new URL("https://accounts.google.com"),
      env.GOOGLE_CLIENT_ID,
      undefined,
      oidc.ClientSecretPost(env.GOOGLE_CLIENT_SECRET)
    );
    return this.configuration;
  }

  async createAuthorizationUrl(input: {
    state: string;
    nonce: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<string> {
    const configuration = await this.getConfiguration();
    const challenge = await oidc.calculatePKCECodeChallenge(input.codeVerifier);

    return oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: input.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state: input.state,
      nonce: input.nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
      prompt: "select_account"
    }).toString();
  }

  async verifyCallback(
    callbackUrl: URL,
    input: { state: string; nonce: string; codeVerifier: string }
  ): Promise<GoogleIdentity> {
    try {
      const configuration = await this.getConfiguration();
      const tokens = await oidc.authorizationCodeGrant(configuration, callbackUrl, {
        expectedState: input.state,
        expectedNonce: input.nonce,
        pkceCodeVerifier: input.codeVerifier
      });

      const claims = tokens.claims();
      const parsed = googleClaimsSchema.safeParse(claims);

      if (!parsed.success) {
        throw new AppError(401, "GOOGLE_IDENTITY_INVALID", "Google did not return a verified email identity.");
      }

      return {
        subject: parsed.data.sub,
        email: parsed.data.email.toLowerCase(),
        emailVerified: true,
        displayName: parsed.data.name ?? null,
        pictureUrl: parsed.data.picture ?? null
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(401, "GOOGLE_AUTHENTICATION_FAILED", "Google authentication could not be completed.");
    }
  }
}