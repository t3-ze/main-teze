import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const md = (dir: string) => glob({ pattern: '**/[^_]*.md', base: `./src/content/${dir}` });
const optDate = z.coerce.date().optional().nullable().transform((v) => v ?? undefined);
const str = z.string().optional().nullable().transform((v) => v ?? '');
const strList = z.array(z.string()).optional().nullable().transform((v) => (v ?? []).filter(Boolean));

const site = defineCollection({
  loader: md('site'),
  schema: z.object({
    title: str,
    subtitle: str,
    avatar: str,
    links: z
      .array(z.object({ label: z.string(), url: z.string() }))
      .optional()
      .nullable()
      .transform((v) => v ?? []),
  }),
});

const characters = defineCollection({
  loader: md('characters'),
  schema: z.object({
    name: z.string(),
    summary: str,
    thumbnail: str,
    date: optDate,
    order: z.number().optional().nullable(),
    tags: strList,
    platforms: z
      .array(z.object({ platform: z.string(), url: z.string(), note: str }))
      .optional()
      .nullable()
      .transform((v) => v ?? []),
    draft: z.boolean().optional().nullable().transform((v) => !!v),
  }),
});

const posts = defineCollection({
  loader: md('posts'),
  schema: z.object({
    title: z.string(),
    date: optDate,
    cover: str,
    characters: strList,
    tags: strList,
    draft: z.boolean().optional().nullable().transform((v) => !!v),
  }),
});

const gallery = defineCollection({
  loader: md('gallery'),
  schema: z.object({
    title: z.string(),
    date: optDate,
    description: str,
    characters: strList,
    images: z
      .array(z.object({ image: z.string(), caption: str, blur: z.boolean().nullish().transform((v) => !!v) }))
      .optional()
      .nullable()
      .transform((v) => (v ?? []).filter((i) => i.image)),
    draft: z.boolean().optional().nullable().transform((v) => !!v),
  }),
});

export const collections = { site, characters, posts, gallery };
