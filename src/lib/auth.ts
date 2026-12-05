import { NextAuthOptions } from 'next-auth';
import GoogleProvider from 'next-auth/providers/google';
import GithubProvider from 'next-auth/providers/github';
import { PrismaAdapter } from '@next-auth/prisma-adapter';
import { prisma } from '@/lib/prisma';
import { getOptionalEnv } from '@/lib/env';

function buildProviders() {
  const providers = [];

  const googleId = getOptionalEnv('GOOGLE_ID');
  const googleSecret = getOptionalEnv('GOOGLE_SECRET');
  if (googleId && googleSecret) {
    providers.push(
      GoogleProvider({
        clientId: googleId,
        clientSecret: googleSecret,
      })
    );
  }

  const githubId = getOptionalEnv('GITHUB_ID');
  const githubSecret = getOptionalEnv('GITHUB_SECRET');
  if (githubId && githubSecret) {
    providers.push(
      GithubProvider({
        clientId: githubId,
        clientSecret: githubSecret,
      })
    );
  }

  return providers;
}

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  providers: buildProviders(),
  secret: getOptionalEnv('NEXTAUTH_SECRET'),
  session: {
    strategy: 'jwt',
    maxAge: 7 * 24 * 60 * 60, // 7 days
    updateAge: 24 * 60 * 60, // 24 hours
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id) {
        token.sub = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
      }
      return session;
    },
  },
  pages: {
    signIn: '/login',
    error: '/login',
  },
};
