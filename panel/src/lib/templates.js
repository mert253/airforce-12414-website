// Starting points for a new article. The paragraphs are writing prompts the author replaces;
// "Haftalık notlardan" has no prompts: its paragraphs come from the selected notes' public excerpts
// (public.create_article_from_notes), so the screen shows the notes picker for it.
export const articleTemplates = [
  { id: 'bos', label: 'Boş yazı', category: 'Takımdan', paragraphs: [] },
  {
    id: 'ozel-gun',
    label: 'Özel gün',
    category: 'Özel Günler',
    paragraphs: [
      'Bugün hangi günü anıyoruz ya da kutluyoruz? Günün anlamını bir iki cümleyle yazın.',
      'Takım olarak bu günde ne yaptık? Kimler katıldı, nerede bir araya geldik?',
      'Bu gün takım için neden önemli? Kısa bir dilekle bitirin.',
    ],
  },
  {
    id: 'frc',
    label: 'FRC gelişmesi',
    category: 'FRC Gelişmeleri',
    paragraphs: [
      'Ne oldu? Sezonla, kurallarla ya da bir etkinlikle ilgili gelişmeyi tek cümleyle özetleyin.',
      'Bu gelişme takımımızın hazırlığını nasıl etkiliyor?',
      'Sırada ne var? Bir sonraki adımı ve tarihini yazın.',
    ],
  },
  {
    id: 'teknik',
    label: 'Teknik yazı',
    category: 'Teknik',
    paragraphs: [
      'Hangi sorunu çözmeye çalıştık? Robotun hangi bölümüyle ilgili olduğunu yazın.',
      'Nasıl çözdük? Denediğimiz yolları ve seçtiğimiz çözümü anlatın.',
      'Ne öğrendik? Bir dahaki sefere neyi farklı yapacağımızı yazın.',
    ],
  },
  { id: 'haftalik', label: 'Haftalık notlardan', category: 'Takımdan', paragraphs: [], fromNotes: true },
];
