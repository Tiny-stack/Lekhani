import type { Matter } from "./store/BookStore";

/** One page before or after the story. `heading` is empty when the page has none. */
export interface Page {
  kind: keyof Matter;
  heading: string;
  text: string;
}

/**
 * The pages of a book in the order of a printed one: after the title page, after the contents,
 * and at the end. The same order and headings as the Rust side uses for the exports.
 */
export function pages(matter: Matter): { opening: Page[]; intro: Page[]; closing: Page[] } {
  const make = (kind: keyof Matter, heading: string): Page[] => (matter[kind].trim() ? [{ kind, heading, text: matter[kind] }] : []);
  return {
    opening: [...make("copyright", ""), ...make("dedication", ""), ...make("epigraph", "")],
    intro: make("note", "Author’s Note"),
    closing: [...make("thanks", "Acknowledgments"), ...make("about", "About the Author")],
  };
}

/** Text for a copyright page, to start from. */
export function copyrightText(author: string, year: number): string {
  const owner = author.trim() || "Author name";
  return (
    `Copyright © ${year} ${owner}\n\n` +
    "All rights reserved. No part of this book may be reproduced in any form without written permission from the author, except for brief quotations in a review.\n\n" +
    "This is a work of fiction. Names, characters, places and events are the product of the author’s imagination or are used fictitiously, and any resemblance to real people, living or dead, is coincidental.\n\n" +
    `First edition, ${year}`
  );
}

/** The pages where each line is kept as typed. The same list as the Rust side. */
export const keepsLines = (kind: string) => kind === "copyright" || kind === "dedication" || kind === "epigraph";
