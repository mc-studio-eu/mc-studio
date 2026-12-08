<script setup lang="ts">
import { findProjectBySlug } from '~/data/projects'

const { locale } = useI18n()
const lang = computed(() => locale.value === 'en' ? 'en' : 'fr')

const pageCopy = {
  fr: {
    title: 'Nos réalisations',
    intro: 'Applications métier, plateformes et sites web conçus par MC Studio.',
    open: 'Voir le projet',
  },
  en: {
    title: 'Selected work',
    intro: 'Business applications, platforms and websites built by MC Studio.',
    open: 'View project',
  },
}
const copy = computed(() => pageCopy[lang.value])

const galleryProjects = [
  {
    title: 'CRM R&A Energy', slug: 'crm-ra-energy', cover: 'crm-ra', width: 1254,
    caption: { fr: 'Un CRM pour organiser la prospection et vérifier les rendez-vous.', en: 'A CRM for prospecting and checking sales appointments.' },
  },
  {
    title: 'Shika Consulting', slug: 'shika-consulting', cover: 'shika-consulting', width: 1280,
    caption: { fr: 'Le site d’un cabinet comptable dédié aux associations.', en: 'A website for an accounting firm serving nonprofits.' },
  },
  {
    title: 'Maison AWL', slug: 'maison-awl', cover: 'maison-awl', width: 1280,
    caption: { fr: 'Une marketplace pour réserver une prestation de home organising.', en: 'A marketplace for booking home organising services.' },
  },
  {
    title: 'Souji Nova', slug: 'souji-nova', cover: 'souji-nova', width: 1280,
    caption: { fr: 'Un site de nettoyage avec demande de devis pour particuliers et entreprises.', en: 'A cleaning services website with quote requests for households and businesses.' },
  },
  {
    title: 'Abri Toi', slug: 'abri-toi', cover: 'abri-toi', width: 1280,
    caption: { fr: 'Un catalogue d’abris d’ombrage pour les collectivités.', en: 'A shade shelter catalogue for local authorities.' },
  },
  {
    title: 'Sotraya', slug: 'sotraya', cover: 'sotraya', width: 1280,
    caption: { fr: 'Un site pour découvrir comment automatiser les tâches répétitives en entreprise.', en: 'A website showing how businesses can automate repetitive tasks.' },
  },
  {
    title: 'R&A Energy', slug: 'ra-energy', cover: 'ra-energy', width: 1280,
    caption: { fr: 'Le site vitrine d’un courtier en énergie pour les professionnels.', en: 'The website of an energy broker for businesses.' },
  },
  {
    title: 'Personal', slug: 'personal', cover: 'personal', width: 1280,
    caption: { fr: 'Un outil IA pour aider les créateurs à préparer leurs publications.', en: 'An AI tool that helps creators draft their posts.' },
  },
].map(project => ({ ...project, href: findProjectBySlug(project.slug)!.externalLink }))

useHead(() => ({ htmlAttrs: { lang: lang.value } }))
useSeoMeta({
  title: () => `${copy.value.title} | MC Studio`,
  description: () => copy.value.intro,
  ogTitle: () => `${copy.value.title} | MC Studio`,
  ogDescription: () => copy.value.intro,
})
</script>

<template>
  <div class="projects-page">
    <StudioNavbar tone="dark" />

    <main class="portfolio">
      <header class="portfolio-intro">
        <h1>{{ copy.title }}<span aria-hidden="true">.</span></h1>
        <p>{{ copy.intro }}</p>
      </header>

      <ul class="project-grid">
        <li v-for="(project, index) in galleryProjects" :key="project.slug">
          <a
            class="project-link"
            :href="project.href"
            :aria-labelledby="'title-' + project.slug"
          >
            <div class="project-preview">
              <img
                :src="`/img/studio/${project.cover}-1280.webp`"
                :srcset="`/img/studio/${project.cover}-640.webp 640w, /img/studio/${project.cover}-1280.webp ${project.width}w`"
                sizes="(max-width: 700px) calc(100vw - 36px), (max-width: 1640px) 47vw, 770px"
                alt=""
                :loading="index < 2 ? 'eager' : 'lazy'"
                decoding="async"
              />
              <span class="project-overlay" aria-hidden="true">{{ copy.open }} <span>↗</span></span>
            </div>
            <div class="project-caption">
              <h2 :id="'title-' + project.slug">{{ project.title }}</h2>
              <span class="project-arrow" aria-hidden="true">↗</span>
              <p>{{ project.caption[lang] }}</p>
            </div>
          </a>
        </li>
      </ul>
    </main>

    <FooterSection />
  </div>
</template>

<style scoped>
.projects-page {
  min-height: 100vh;
  background: #0f0f0f;
  color: #fafafa;
  font-family: 'Host Grotesk', Inter, sans-serif;
}
.portfolio {
  width: min(1560px, calc(100% - clamp(36px, 5.4vw, 88px)));
  margin-inline: auto;
  padding-bottom: clamp(72px, 8vw, 128px);
}
.portfolio-intro {
  position: relative;
  padding: clamp(44px, 6vw, 94px) 0 clamp(44px, 5vw, 80px);
  border-bottom: 1px solid #ffffff29;
  text-align: center;
}
.portfolio-intro::before,
.portfolio-intro::after {
  content: '';
  position: absolute;
  bottom: -4px;
  width: 1px;
  height: 7px;
  background: #777;
}
.portfolio-intro::before { left: 0; }
.portfolio-intro::after { right: 0; }
.portfolio-intro h1 {
  margin: 0;
  background: none;
  -webkit-text-fill-color: currentColor;
  color: #fafafa;
  font-family: inherit;
  font-size: clamp(2.8rem, 5.4vw, 5.6rem);
  font-weight: 500;
  letter-spacing: -.065em;
  line-height: 1;
}
.portfolio-intro h1 span { color: #f0bf6c; }
.portfolio-intro p {
  max-width: 48ch;
  margin: 16px auto 0;
  color: #aeaeae;
  font: 400 clamp(.95rem, 1.2vw, 1.125rem)/1.5 Inter, sans-serif;
  text-wrap: balance;
}
.project-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: clamp(28px, 2.6vw, 44px) clamp(16px, 1.5vw, 24px);
  margin: 0;
  padding: clamp(22px, 2.7vw, 42px) 0 0;
  list-style: none;
}
.project-link { display: block; color: inherit; text-decoration: none; }
.project-link:focus-visible { outline: 2px solid #f0bf6c; outline-offset: 5px; }
.project-preview {
  position: relative;
  overflow: hidden;
  aspect-ratio: 1.73;
  border-radius: 6px;
  background: #202020;
}
.project-preview img { display: block; width: 100%; height: 100%; object-fit: cover; }
.project-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: .45em;
  background: rgb(12 12 12 / 65%);
  backdrop-filter: blur(5px);
  color: #fff;
  opacity: 0;
  font-size: clamp(1.25rem, 2vw, 2rem);
  font-weight: 500;
  letter-spacing: -.035em;
  transition: opacity .22s ease-out;
}
.project-caption {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: baseline;
  padding-top: 15px;
}
.project-caption h2 { margin: 0; font-size: 1.125rem; font-weight: 550; line-height: 1.3; letter-spacing: -.025em; }
.project-arrow { color: #f0bf6c; line-height: 1; }
.project-caption p { grid-column: 1 / -1; margin: 3px 0 0; color: #aaa; font: 400 .9rem/1.5 Inter, sans-serif; }
.project-link:focus-visible .project-overlay { opacity: 1; }
@media (hover: hover) and (pointer: fine) {
  .project-link:hover .project-overlay { opacity: 1; }
}
@media (max-width: 700px) {
  .project-grid { grid-template-columns: 1fr; }
  .project-caption { padding-top: 11px; }
}
@media (prefers-reduced-motion: reduce) {
  .project-overlay { transition: none; }
}
</style>
