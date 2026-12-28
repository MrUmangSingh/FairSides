"use client";

import Link from "next/link";
import { AccountMenu } from "@/components/account";
import { rememberReturn } from "@/lib/return-to";
import { useStore } from "@/lib/store";

export function SiteHeader() {
  const { userId, players, cloud, signedIn, ready } = useStore();
  const me = userId ? players[userId] : null;

  return (
    <header className="sticky top-0 z-40 h-[4.5rem] border-b border-white/5 bg-turf/55 backdrop-blur-xl">
      <div className="mx-auto flex h-full w-full max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-5">
      <Link href="/" className="flex items-center gap-2.5" aria-label="Fairsides home">
        <span aria-hidden className="flex">
          <span className="size-4 rounded-full bg-bib-a" />
          <span className="-ml-1.5 size-4 rounded-full bg-bib-b" />
        </span>
        {/* The smallest phones have room for the two bibs only; the link is still named. */}
        <span className="font-display text-base font-extrabold leading-none tracking-tight max-[359px]:hidden sm:text-lg">Fairsides</span>
      </Link>
      <nav className="flex items-center whitespace-nowrap text-sm font-medium sm:gap-3">
        <Link href="/matches" className="rounded px-1.5 py-2 sm:px-2 hover:underline underline-offset-4">
          Matches
        </Link>
        <Link href="/coach" className="mr-1.5 rounded px-1.5 py-2 sm:mr-0 sm:px-2 hover:underline underline-offset-4">
          Coach
        </Link>
        <Link href="/matches/new" className="hidden rounded px-2 py-2 hover:underline underline-offset-4 sm:block">
          Create match
        </Link>
        {me ? (
          <AccountMenu me={me} />
        ) : (
          <Link
            href="/profile"
            className="btn btn-line btn-sm"
            onClick={() => rememberReturn(window.location.pathname)}
          >
            {cloud && ready && !signedIn ? (
              "Sign in"
            ) : (
              <span>
                <span className="max-sm:sr-only">Create </span>
                <span className="max-sm:capitalize">profile</span>
              </span>
            )}
          </Link>
        )}
      </nav>
      </div>
    </header>
  );
}
