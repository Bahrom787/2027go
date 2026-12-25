import type { Admission, DocKind, ISODate, ProgramField, ProgramLanguage, RequirementKind, Verified } from './types';

/**
 * Admission facts for the two universities named in the specification, for entry in 2027.
 *
 * Every line was read on the official page given as its source on the day in `ADMISSION_CHECKED`.
 * Nothing here is estimated: where the source gives no number, the text says so; where a page could
 * not be read with certainty, the record is marked as not confirmed. There are no cut-off scores and
 * no chances of admission, because the universities publish none.
 */
export const ADMISSION_CHECKED: ISODate = '2026-12-25';
export const ADMISSION_YEAR = 2027;

type L = { ru: string; en: string };
const l = (ru: string, en: string): L => ({ ru, en });
const NONE = l('', '');

interface SeedProgram {
  title: string;
  unit: string;
  field: ProgramField;
  language: ProgramLanguage;
  years: number | null;
  tuition: L;
  hsk: L;
  english: L;
  csca: L;
  sat: L;
  deadline: L;
  note: L;
  source: string;
  status?: Verified;
}

interface Seed {
  name: string;
  site: string;
  country: L;
  city: L;
  programs: SeedProgram[];
  requirements: { kind: RequirementKind; text: L; source: string; status?: Verified; year?: number | null }[];
  deadlines: { title: L; date: ISODate; note: L; source: string }[];
  scholarships: { kind: 'scholarship' | 'grant'; title: string; text: L; source: string }[];
  items: { group: 'document' | 'step'; kind: DocKind; title: L; note?: L; source: string; status?: Verified }[];
}

// Zhejiang University
const ZG = 'https://iczu.zju.edu.cn/admissionsen/2026/1110/c95498a3225495/page.htm';
const ZC = 'https://iczu.zju.edu.cn/_upload/article/files/c9/7e/7814085c40f2a430addf18fd4553/efde9e8e-391f-4dff-a11c-5a9e0a2661c6.pdf';
const ZE = 'https://iczu.zju.edu.cn/_upload/article/files/0f/d6/b10d4dee4017b5f2898acb548c3a/291c6d13-dfab-41be-9d98-116e62a17387.pdf';
const CSCA = 'https://www.csca.cn';

const zjuChinese = (title: string, unit: string, field: ProgramField, extra: Partial<SeedProgram> = {}): SeedProgram => ({
  title, unit, field, language: 'zh', years: 4,
  tuition: l('24 800 юаней в год', 'RMB 24,800 a year'),
  hsk: l('HSK 5, 180 баллов', 'HSK 5 with a score of 180'),
  english: NONE,
  csca: l('Китайский язык, математика, физика; экзамен на китайском', 'Chinese, Mathematics, Physics; taken in Chinese'),
  sat: l('Прикладывается при наличии; минимального балла нет', 'Submitted if available; no minimum score'),
  deadline: l('28 февраля 2027', '28 February 2027'),
  note: NONE, source: ZC, ...extra,
});
/** In the catalogue the conditions of these programmes share one cell with the first programme of the college. */
const zjuShared = (title: string, unit: string, field: ProgramField): SeedProgram => ({
  title, unit, field, language: 'zh', years: null, tuition: l('24 800 юаней в год', 'RMB 24,800 a year'), hsk: NONE, english: NONE, csca: NONE, sat: NONE,
  deadline: l('28 февраля 2027', '28 February 2027'),
  note: l(
    'В каталоге условия напечатаны одной ячейкой на весь колледж. Длительность, HSK, CSCA и требование по английскому для этой специальности сверьте по каталогу.',
    'The catalogue prints the conditions in one cell for the whole college. Check the length, HSK, CSCA and the English requirement of this programme against the catalogue.',
  ),
  source: ZC, status: 'unconfirmed',
});
const ZJU_ENGLISH_TEST = l(
  'IELTS 6.0 (не ниже 5.0 за каждую часть), TOEFL iBT 75 (не ниже 15 за раздел), CAE 170 или Duolingo 100',
  'IELTS 6.0 (at least 5.0 in each component), TOEFL iBT 75 (at least 15 in each section), CAE 170 or Duolingo 100',
);

const ZJU: Seed = {
  name: 'Zhejiang University',
  site: 'https://iczu.zju.edu.cn/admissionsen/',
  country: l('Китай', 'China'),
  city: l('Ханчжоу', 'Hangzhou'),
  programs: [
    zjuChinese('Computer Science and Technology', 'College of Computer Science and Technology', 'cs', {
      english: l('TOEFL от 80 или IELTS от 6.5, если английский не родной', 'TOEFL 80 or IELTS 6.5 and above for non-native speakers of English'),
      note: l('Нужны хорошая математика и уверенный разговорный китайский.', 'Good mathematics and good spoken Mandarin are expected.'),
    }),
    zjuShared('Software Engineering', 'College of Computer Science and Technology', 'se'),
    zjuShared('Information Safety', 'College of Computer Science and Technology', 'cs'),
    zjuShared('Artificial Intelligence', 'College of Artificial Intelligence', 'ai'),
    zjuChinese('Intelligent Engineering and Creative Design', 'College of Artificial Intelligence', 'ai', {
      english: l('TOEFL от 80 или IELTS от 6.5, если английский не родной', 'TOEFL 80 or IELTS 6.5 and above for non-native speakers of English'),
      note: l('Ждут сильные школьные оценки по точным наукам; опыт программирования или робототехники приветствуется.', 'Strong school grades in science are expected; experience in programming or robotics is welcome.'),
    }),
    zjuChinese('Information Engineering', 'College of Information Science and Electronic Engineering', 'ce', {
      note: l('Нужны хорошие математика и физика, уверенный разговорный китайский.', 'Good mathematics and physics and good spoken Mandarin are expected.'),
    }),
    zjuChinese('Automation', 'College of Control Science and Engineering', 'robotics', {
      note: l('Принимает заявления и вторым приоритетом (отметка ☆ в каталоге).', 'Also accepts second-preference applications (marked ☆ in the catalogue).'),
    }),
    zjuChinese('Electrical Engineering and Automation', 'College of Electrical Engineering', 'eng'),
    zjuChinese('Mechanical Engineering', 'School of Mechanical Engineering', 'eng'),
    {
      title: 'Civil Engineering (Sustainable and Smart Cities)', unit: 'College of Civil Engineering and Architecture', field: 'eng', language: 'en', years: 4,
      tuition: l('80 000 юаней в год', 'RMB 80,000 a year'), hsk: l('Не требуется', 'Not required'), english: ZJU_ENGLISH_TEST,
      csca: l('Математика, физика; экзамен на английском', 'Mathematics, Physics; taken in English'),
      sat: l('Прикладывается при наличии; минимального балла нет', 'Submitted if available; no minimum score'),
      deadline: l('Первый раунд — 28 февраля 2027, второй — 31 мая 2027', 'First round 28 February 2027, second round 31 May 2027'),
      note: l('Нужны удовлетворительные школьные оценки по математике и физике.', 'Satisfactory school grades in mathematics and physics are required.'), source: ZE,
    },
    {
      title: 'Biomedical Engineering', unit: 'International School of Medicine (Yiwu)', field: 'eng', language: 'en', years: 4,
      tuition: l('42 800 юаней в год', 'RMB 42,800 a year'), hsk: l('Не требуется', 'Not required'), english: ZJU_ENGLISH_TEST,
      csca: l('Математика, химия; экзамен на английском', 'Mathematics, Chemistry; taken in English'),
      sat: l('Прикладывается при наличии; минимального балла нет', 'Submitted if available; no minimum score'),
      deadline: l('31 мая 2027', '31 May 2027'),
      note: l('Нужно не меньше 70% по школьным математике, физике, химии и биологии.', 'At least 70% in school mathematics, physics, chemistry and biology is required.'), source: ZE,
    },
  ],
  requirements: [
    { kind: 'eligibility', source: ZG, text: l('Иностранный гражданин с обычным заграничным паспортом. Возраст, как правило, от 18 до 25 лет. Средняя школа окончена: при подаче можно приложить справку об обучении, аттестат нужен к регистрации.', 'A non-Chinese citizen with an ordinary private passport. Aged 18 to 25 in principle. High school completed: a student status certificate is accepted at application, the diploma is due by registration.') },
    { kind: 'eligibility', source: ZG, text: l('Тем, кому на 1 сентября 2027 года нет 18 лет, нужно гарантийное письмо опекуна, который живёт в материковом Китае.', 'Applicants under 18 on 1 September 2027 need a guarantee letter from a guardian who lives in mainland China.') },
    { kind: 'csca', source: ZG, text: l('Нужен отчёт о результатах CSCA, экзамен сдаётся заранее. Предметы и язык экзамена зависят от специальности и указаны в каталоге: для программ на китайском — на китайском, для программ на английском — на английском.', 'A CSCA score report is required and the test is taken in advance. Subjects and the language of the test depend on the programme and are given in the catalogue: Chinese for Chinese-taught programmes, English for English-taught ones.') },
    { kind: 'hsk', source: ZG, text: l('Для программ на китайском нужен сертификат HSK; уровень и балл указаны в каталоге по каждой специальности. Освобождение возможно, если обязательные школьные предметы преподавались на китайском.', 'Chinese-taught programmes require an HSK certificate; the level and score are given in the catalogue for each programme. An exemption is possible when compulsory school courses were taught in Chinese.') },
    { kind: 'english', source: ZG, text: l('Для программ на английском нужен результат теста по английскому (TOEFL, IELTS или другого), если английский не родной. Минимальные баллы указаны в каталоге по каждой программе.', 'English-taught programmes require an English test score report (TOEFL, IELTS or another) from non-native speakers. Minimum scores are given in the catalogue for each programme.') },
    { kind: 'english', source: ZE, text: l('В каталоге программ на английском на 2027 год: Clinical Medicine (MBBS), Biomedical Engineering, Global Communication and Management, две программы двойного диплома ZJU-UoE, Civil Engineering и Architecture. Computer Science, Software Engineering и Artificial Intelligence в нём нет — они в каталоге программ на китайском.', 'The 2027 catalogue of English-taught programmes lists Clinical Medicine (MBBS), Biomedical Engineering, Global Communication and Management, two ZJU-UoE dual degree programmes, Civil Engineering and Architecture. Computer Science, Software Engineering and Artificial Intelligence are not in it: they are in the catalogue of Chinese-taught programmes.') },
    { kind: 'sat', source: ZG, text: l('Результаты SAT, IB, A-Level, ACT или национального вступительного экзамена прикладываются при наличии. Минимальный балл в руководстве не указан.', 'Results of SAT, IB, A-Level, ACT or a national university entrance examination are submitted if available. The guide gives no minimum score.') },
    { kind: 'exams', source: ZG, text: l('Отдельного вступительного экзамена, кроме CSCA, в руководстве нет. Прошедших проверку документов приглашают на видеоинтервью, которое назначает факультет.', 'The guide names no entrance examination other than CSCA. Applicants who pass the document review are invited to a video interview arranged by the academic school.') },
    { kind: 'procedure', source: ZG, text: l('Порядок: CSCA → онлайн-заявление → оплата сбора → проверка и видеоинтервью → решение по школьной успеваемости, языку и интервью. После предварительного зачисления нужно в указанный срок оплатить первый год обучения, иначе предложение аннулируется.', 'Order: CSCA → online application → fee payment → review and video interview → decision based on school performance, language proficiency and the interview. After pre-admission the first-year tuition must be paid within the stated window, or the offer is cancelled.') },
    { kind: 'tuition', source: ZG, text: l('Регистрационный сбор — 800 юаней, не возвращается. Заявление без оплаты до конца срока недействительно.', 'The application fee is RMB 800 and is not refunded. An application without payment before the deadline is invalid.') },
    { kind: 'tuition', source: ZC, text: l('Программы на китайском: 24 800 юаней в год для большинства специальностей, включая ИТ и инженерные; 19 800 — гуманитарные; 29 800 — School of Medicine и Art and Science and Technology.', 'Chinese-taught programmes: RMB 24,800 a year for most, including IT and engineering; 19,800 for the humanities; 29,800 for the School of Medicine and Art and Science and Technology.') },
    { kind: 'other', source: ZG, text: l('Документы не на китайском и не на английском нужны с нотариально заверенным переводом. Паспорт должен действовать не меньше чем до 1 марта 2028 года.', 'Documents in languages other than Chinese or English need notarised translations. The passport must be valid until 1 March 2028 or later.') },
  ],
  deadlines: [
    { title: l('Основной срок подачи заявления', 'Main application deadline'), date: '2027-02-28', source: ZG, note: l('По пекинскому времени, день включительно. В примечании каталога программ на китайском напечатано «February 28, 2026» — это расходится с руководством 2027 года; ориентир — руководство.', 'Beijing time, the day itself included. A note in the Chinese-taught catalogue prints “February 28, 2026”, which disagrees with the 2027 guide; the guide is the reference.') },
    { title: l('Срок для отдельных специальностей и программ на английском', 'Deadline for certain majors and English-taught programmes'), date: '2027-05-31', source: ZG, note: l('Какие специальности закрываются 31 мая, указано в каталогах.', 'The catalogues say which programmes close on 31 May.') },
    { title: l('CSCA: конец регистрации на сессию 23–24 января', 'CSCA: registration for the 23–24 January session closes'), date: '2027-01-06', source: CSCA, note: l('Регистрация с 30 декабря 2026, 15:00, до 6 января 2027, 23:59 по Пекину. Это последняя сессия до основного срока подачи.', 'Registration runs from 30 December 2026, 15:00, to 6 January 2027, 23:59 Beijing time. This is the last session before the main application deadline.') },
    { title: l('CSCA: сессия 13–14 марта', 'CSCA: 13–14 March session'), date: '2027-03-13', source: CSCA, note: l('Время регистрации ещё не объявлено. Сессия проходит после основного срока 28 февраля.', 'The registration period is not announced yet. The session takes place after the main deadline of 28 February.') },
    { title: l('CSCA: сессия 24–25 апреля', 'CSCA: 24–25 April session'), date: '2027-04-24', source: CSCA, note: l('Время регистрации ещё не объявлено.', 'The registration period is not announced yet.') },
    { title: l('CSCA: сессия 26–27 июня', 'CSCA: 26–27 June session'), date: '2027-06-26', source: CSCA, note: l('Время регистрации ещё не объявлено. Сессия проходит после всех сроков подачи.', 'The registration period is not announced yet. The session takes place after every application deadline.') },
  ],
  scholarships: [
    { kind: 'scholarship', title: 'Chinese Government Scholarship — Bilateral Program (Type A)', source: ZG, text: l('Только для программ на китайском. Заявка подаётся через посольство или консульство Китая в своей стране, Zhejiang University указывается первым приоритетом. Сроки и суммы в руководстве не названы.', 'Chinese-taught programmes only. The application goes through the Chinese embassy or consulate in the home country, with Zhejiang University as the first preference. The guide names no dates or amounts.') },
    { kind: 'scholarship', title: 'Zhejiang Government Scholarship', source: ZG, text: l('Только для программ на китайском. Форма заявки на стипендию загружается в систему подачи вместе с остальными документами. Суммы в руководстве не названы.', 'Chinese-taught programmes only. The scholarship application form is uploaded to the online application system with the other materials. The guide names no amounts.') },
    { kind: 'scholarship', title: 'Scholarships of English-taught programmes', source: ZG, text: l('Руководство называет стипендии программ двойного диплома ZJU-UoE, программы Global Communication and Management и стипендии первокурсникам MBBS и Biomedical Engineering. Условия и суммы — на страницах этих программ.', 'The guide names scholarships of the ZJU-UoE dual degree programmes, of Global Communication and Management, and freshman scholarships for MBBS and Biomedical Engineering. Conditions and amounts are on the pages of those programmes.') },
  ],
  items: [
    { group: 'document', kind: 'passport', source: ZG, title: l('Страница паспорта с личными данными', 'Passport information page'), note: l('Срок действия — не раньше 1 марта 2028 года.', 'Valid until 1 March 2028 or later.') },
    { group: 'document', kind: 'diploma', source: ZG, title: l('Аттестат или справка об обучении', 'High school diploma or student status certificate') },
    { group: 'document', kind: 'certificate', source: ZG, title: l('Оценки за все школьные курсы', 'Transcripts for all high school courses'), note: l('Рекомендуется указать место в классе или процентиль.', 'Class rank or percentile is recommended.') },
    { group: 'document', kind: 'certificate', source: ZG, title: l('Результаты международных тестов или национального экзамена', 'International test or national examination results'), note: l('SAT, IB, A-Level, ACT и другие — при наличии.', 'SAT, IB, A-Level, ACT and others, if available.') },
    { group: 'document', kind: 'certificate', source: ZG, title: l('Сертификат по языку: HSK или тест по английскому', 'Language certificate: HSK or an English test') },
    { group: 'document', kind: 'certificate', source: ZG, title: l('Отчёт о результатах CSCA', 'CSCA score report') },
    { group: 'document', kind: 'letter', source: ZG, title: l('Личное заявление, около 800 слов', 'Personal statement, about 800 words') },
    { group: 'document', kind: 'recommendation', source: ZG, title: l('Два рекомендательных письма', 'Two recommendation letters'), note: l('Желательно от школьных учителей; с подписью, телефоном и электронной почтой.', 'Preferably from high school teachers; with signature, phone and email.') },
    { group: 'document', kind: 'certificate', source: ZG, title: l('Дипломы и грамоты за учебные достижения', 'Academic award certificates'), note: l('При наличии.', 'If available.') },
    { group: 'document', kind: 'translation', source: ZG, title: l('Нотариальные переводы документов', 'Notarised translations'), note: l('Для документов не на китайском и не на английском.', 'For documents not in Chinese or English.') },
    { group: 'document', kind: 'application', source: ZG, title: l('Подписанная форма Commitments for ZJU International Student Application', 'Signed Commitments for ZJU International Student Application'), note: l('Подпись от руки, файл PDF.', 'Hand-signed, as a PDF.') },
    { group: 'document', kind: 'other', source: ZG, title: l('Гарантийное письмо опекуна', 'Guardian guarantee letter'), note: l('Только если на 1 сентября 2027 года нет 18 лет.', 'Only for applicants under 18 on 1 September 2027.') },
    { group: 'step', kind: 'other', source: ZG, title: l('Сдать CSCA и получить отчёт', 'Take the CSCA and get the score report') },
    { group: 'step', kind: 'application', source: ZG, title: l('Заполнить онлайн-заявление на intlstudent.zju.edu.cn', 'Complete the online application at intlstudent.zju.edu.cn') },
    { group: 'step', kind: 'other', source: ZG, title: l('Оплатить регистрационный сбор 800 юаней', 'Pay the application fee of RMB 800') },
    { group: 'step', kind: 'other', source: ZG, title: l('Пройти видеоинтервью', 'Take the video interview') },
    { group: 'step', kind: 'other', source: ZG, title: l('Оплатить первый год обучения после предварительного зачисления', 'Pay the first-year tuition after pre-admission') },
  ],
};

// Tsinghua University
const T = 'https://international.join-tsinghua.edu.cn';
const TE = `${T}/Admission1/Eligibility.htm`;
const TS = `${T}/Admission1/Schedule.htm`;
const TP = `${T}/Admission1/Application_Procedures.htm`;
const TD = `${T}/Divisions1.htm`;
const TF = `${T}/Admission1/Fees.htm`;
const TH = `${T}/Admission1/Freshmen_Scholarships1.htm`;
const TZ = `${T}/info/1082/1185.htm`;

const thu = (title: string, unit: string, field: ProgramField, note: L): SeedProgram => ({
  title, unit, field, language: 'zh-en', years: null,
  tuition: l('30 000 юаней в год; страница не называет учебный год', 'RMB 30,000 a year; the page does not name the academic year'),
  hsk: l('HSK 5 и выше, больше 60 баллов за аудирование, чтение и письмо', 'HSK 5 or above with more than 60 in listening, reading and writing'),
  english: l('Результат TOEFL или IELTS, если английский не родной; минимальный балл не указан', 'TOEFL or IELTS results from non-native speakers; no minimum score is given'),
  csca: l('Принимается как один из международных тестов; обязательным не назван', 'Accepted as one of the international tests; not named as mandatory'),
  sat: l('Принимается как один из международных тестов; минимального балла нет', 'Accepted as one of the international tests; no minimum score'),
  deadline: l('28 февраля 2027, 17:00 по Пекину (второй раунд)', '28 February 2027, 17:00 Beijing time (second round)'),
  note, source: TD,
});
const PHYSICS = l('Нужна физика в школьной программе. Список направлений может измениться к зачислению.', 'Physics is required as a high school subject. The list is subject to change at enrolment.');

const TSINGHUA: Seed = {
  name: 'Tsinghua University',
  site: `${T}/`,
  country: l('Китай', 'China'),
  city: l('Пекин', 'Beijing'),
  programs: [
    thu('Computer Science and Technology', 'Computer Science division, Department of Computer Science and Technology', 'cs', PHYSICS),
    thu('Artificial Intelligence', 'Wuqiong College', 'ai', PHYSICS),
    thu('Software Engineering', 'Dushi College; Shuimu College', 'se', PHYSICS),
    thu('Electronic Information Science and Technology', 'Electronic Information division, Department of Electronic Engineering', 'ce', PHYSICS),
    thu('Automation', 'Automation division, Department of Automation', 'robotics', PHYSICS),
    thu('Mechanical Engineering; Vehicle Engineering', 'Intelligent Manufacturing and Equipment division', 'eng', PHYSICS),
    {
      title: 'Global Talents in Science and Engineering Program', unit: 'Zijing College', field: 'eng', language: 'en', years: 4,
      tuition: l('100 000 юаней в год', 'RMB 100,000 a year'), hsk: l('Не требуется', 'Not required'),
      english: l('Результат TOEFL, IELTS или другого теста, если английский не родной; минимальный балл не указан', 'TOEFL, IELTS or another test report from non-native speakers; no minimum score is given'),
      csca: l('В руководстве программы не упомянут', 'Not mentioned in the programme guide'),
      sat: l('Прикладывается при наличии; минимального балла нет', 'Submitted where applicable; no minimum score'),
      deadline: l('28 февраля 2027, 17:00 по Пекину (второй раунд)', '28 February 2027, 17:00 Beijing time (second round)'),
      note: l('Всё обучение на английском. Объединяет информационные технологии, машиностроение, строительство и дизайн; степень — бакалавр инженерии.', 'Taught entirely in English. Combines information science and technology, mechanical engineering, civil engineering and design science; the degree is a Bachelor of Engineering.'),
      source: TZ,
    },
  ],
  requirements: [
    { kind: 'eligibility', source: TE, text: l('Иностранный гражданин без гражданства КНР, с действующим иностранным паспортом на момент подачи. Аттестат о среднем образовании, полученный при очном обучении. Хорошее физическое и психическое здоровье.', 'A foreign national without Chinese nationality who holds a valid foreign passport at the time of application. A high school graduation certificate earned through full-time, in-person education. Good physical and mental health.') },
    { kind: 'eligibility', source: TE, text: l('На 1 сентября 2027 года должно исполниться 18 лет. Тем, кто младше, при регистрации нужно гарантийное заявление опекуна в Китае с подтверждающими документами.', 'Applicants must be at least 18 on 1 September 2027. Those who are younger must present a guarantee statement of a guardian in China with supporting documents at registration.') },
    { kind: 'exams', source: TE, text: l('Выдающуюся успеваемость подтверждают школьными оценками, национальными экзаменами, международными тестами (CSCA, SAT, ACT, A-Level, AP, IB и другими) и наградами олимпиад. Ни один тест не назван обязательным, минимальные баллы не указаны.', 'Outstanding academic performance is shown by school transcripts, national examinations, international tests (CSCA, SAT, ACT, A-Level, AP, IB and others) and Olympiad awards. No test is named as mandatory and no minimum scores are given.') },
    { kind: 'exams', source: TP, text: l('После проверки документов проводится Comprehensive Assessment. Его формат и дата объявляются заранее; на странице их нет. Для направлений Architecture и Arts дополнительно смотрят портфолио.', 'Document screening is followed by a Comprehensive Assessment. Its method and date are announced in advance and are not on the page. Architecture and Arts applicants also go through a portfolio review.') },
    { kind: 'hsk', source: TE, text: l('Программы на китайском и английском: HSK 5 и выше, больше 60 баллов за аудирование, чтение и письмо. Освобождение — для носителей китайского и окончивших школу с преподаванием на китайском, по решению университета.', 'Chinese-English-taught programmes: HSK 5 or above with more than 60 in listening, reading and writing. A waiver is possible for native speakers of Chinese and graduates of Chinese-taught high schools, subject to approval.') },
    { kind: 'english', source: TE, text: l('Нужен высокий уровень английского. Те, для кого английский не родной, подают официальный результат теста (TOEFL, IELTS или другого). Минимальные баллы не указаны. Для программ на английском HSK не нужен.', 'Strong English is required. Non-native speakers submit an official test result (TOEFL, IELTS or another). No minimum scores are given. English-taught programmes need no proof of Chinese.') },
    { kind: 'csca', source: TE, text: l('CSCA назван среди принимаемых международных тестов, но не обязательным.', 'CSCA is listed among the accepted international tests but is not named as mandatory.') },
    { kind: 'sat', source: TE, text: l('SAT назван среди принимаемых международных тестов. Минимальный балл не указан.', 'SAT is listed among the accepted international tests. No minimum score is given.') },
    { kind: 'procedure', source: TP, text: l('Порядок: учётная запись в системе подачи → анкета в сроки раунда → загрузка документов → оплата сбора 800 юаней → проверка документов → Comprehensive Assessment → решение по успеваемости, языку, материалам и результатам оценки. Подлинники и гражданство проверяют на всём пути.', 'Order: an account in the Online Application System → the form within the round → uploading documents → paying the RMB 800 fee → document screening → Comprehensive Assessment → a decision based on academic performance, language, materials and the assessment. Originals and nationality status are verified throughout.') },
    { kind: 'procedure', source: TD, text: l('Поступают на направление (division) или в колледж, а не сразу на специальность. Список направлений и специальностей может измениться к зачислению.', 'Applicants are admitted to a division or a college, not straight to a major. The list of divisions and majors is subject to change at enrolment.') },
    { kind: 'tuition', source: TF, year: null, status: 'unconfirmed', text: l('Обучение на китайском и английском: 30 000 юаней в год для инженерных и естественно-научных направлений и колледжей (в том числе Computer Science, Electronic Information, Automation, Wuqiong, Dushi, Shuimu); 26 000 — экономика, право, Xinya, Rixin, Zhishan. Страховка — 800 юаней в год. Страница не называет учебный год, к которому относятся суммы.', 'Chinese-English-taught study: RMB 30,000 a year for engineering and science divisions and colleges (including Computer Science, Electronic Information, Automation, Wuqiong, Dushi, Shuimu); 26,000 for economics, law, Xinya, Rixin, Zhishan. Insurance is RMB 800 a year. The page does not name the academic year the amounts apply to.') },
    { kind: 'tuition', source: TZ, text: l('Программы на английском колледжей Zijing и Zhishan: 100 000 юаней в год. Регистрационный сбор — 800 юаней, не возвращается.', 'English-taught programmes of Zijing and Zhishan colleges: RMB 100,000 a year. The application fee is RMB 800 and is not refunded.') },
  ],
  deadlines: [
    { title: l('Второй раунд: конец приёма заявлений, 17:00 по Пекину', 'Second round: applications close, 17:00 Beijing time'), date: '2027-02-28', source: TS, note: l('Приём открыт с 21 ноября 2026, 08:00. Результаты — в начале мая 2027 года. Первый раунд закрылся 20 ноября 2026 года. Формат и дата Comprehensive Assessment объявляются отдельно.', 'Applications opened on 21 November 2026, 08:00. Results are released in early May 2027. The first round closed on 20 November 2026. The method and date of the Comprehensive Assessment are announced separately.') },
  ],
  scholarships: [
    { kind: 'scholarship', title: 'Chinese Government Scholarship (Type A)', source: TH, text: l('Заявка подаётся через посольство или консульство Китая в своей стране, Tsinghua указывается первым приоритетом. Приём обычно идёт с ноября 2026 по апрель 2027 года и зависит от страны. Суммы на странице не названы.', 'The application goes through the Chinese embassy or consulate in the home country, with Tsinghua as the first-priority institution. The period is usually November 2026 to April 2027 and varies by country. The page names no amounts.') },
    { kind: 'scholarship', title: 'Tsinghua University International Undergraduate Freshmen Scholarship', source: TH, text: l('Покрывает обучение за первый год полностью, наполовину или частично. Заявка — в системе подачи. Суммы и срок на странице не названы. Две стипендии для первокурсников одновременно получить нельзя. Со второго года можно подавать на другие стипендии, в том числе Beijing Government Scholarship.', 'Covers the first-year tuition in full, in half or in part. Applied for in the online application system. The page names no amounts and no deadline. The two freshman scholarships cannot be held together. From the second year students may apply for other scholarships, including the Beijing Government Scholarship.') },
  ],
  items: [
    { group: 'document', kind: 'passport', source: TE, title: l('Действующий иностранный паспорт и документы о гражданстве', 'Valid foreign passport and nationality status documents') },
    { group: 'document', kind: 'diploma', source: TE, title: l('Аттестат о среднем образовании', 'High school graduation certificate') },
    { group: 'document', kind: 'certificate', source: TZ, title: l('Школьные оценки на китайском или английском', 'School transcripts in Chinese or English') },
    { group: 'document', kind: 'certificate', source: TZ, title: l('Результаты национального экзамена и международных тестов', 'National examination and international test results'), note: l('SAT, ACT, A-Level, AP, IB, CSCA и другие — при наличии.', 'SAT, ACT, A-Level, AP, IB, CSCA and others, where applicable.') },
    { group: 'document', kind: 'certificate', source: TE, title: l('Результат теста по английскому', 'English test report'), note: l('Если английский не родной.', 'For non-native speakers of English.') },
    { group: 'document', kind: 'certificate', source: TE, title: l('Сертификат HSK 5', 'HSK 5 certificate'), note: l('Для программ на китайском и английском; для программ на английском не нужен.', 'For Chinese-English-taught programmes; not needed for English-taught ones.') },
    { group: 'document', kind: 'certificate', source: TZ, title: l('Награды олимпиад и другие подтверждающие материалы', 'Olympiad awards and other supporting materials'), note: l('При наличии.', 'If available.') },
    { group: 'document', kind: 'other', source: TE, title: l('Гарантийное заявление опекуна в Китае', 'Guarantee statement of a guardian in China'), note: l('Только если на 1 сентября 2027 года нет 18 лет.', 'Only for applicants under 18 on 1 September 2027.') },
    { group: 'document', kind: 'letter', source: TP, status: 'unconfirmed', title: l('Мотивационное письмо и рекомендации', 'Personal statement and recommendations'), note: l('На прочитанных официальных страницах не упомянуты. Полный список загружаемых документов дан отдельным файлом на странице Application Procedures — сверьте по нему.', 'Not mentioned on the official pages that were read. The full list of documents to upload is a separate file on the Application Procedures page: check against it.') },
    { group: 'step', kind: 'application', source: TP, title: l('Создать учётную запись в Online Application System', 'Create an account in the Online Application System') },
    { group: 'step', kind: 'application', source: TP, title: l('Заполнить анкету и загрузить документы в сроки раунда', 'Complete the form and upload the documents within the round') },
    { group: 'step', kind: 'other', source: TP, title: l('Оплатить регистрационный сбор 800 юаней и отправить заявление', 'Pay the RMB 800 application fee and submit') },
    { group: 'step', kind: 'other', source: TP, title: l('Пройти Comprehensive Assessment', 'Take the Comprehensive Assessment') },
  ],
};

export const ADMISSION_SEEDS = { zju: ZJU, tsinghua: TSINGHUA } as const;
export type SeedKey = keyof typeof ADMISSION_SEEDS;
export const SEED_KEYS = Object.keys(ADMISSION_SEEDS) as SeedKey[];
export const seedName = (key: SeedKey) => ADMISSION_SEEDS[key].name;

/** Copies a university from the built-in catalogue into the person's records, where every line can be edited. */
export function seedUniversity(key: SeedKey, locale: 'ru' | 'en', newId: () => string): Admission {
  const seed = ADMISSION_SEEDS[key];
  const universityId = newId();
  const sourced = (source: string, status: Verified = 'confirmed', year: number | null = ADMISSION_YEAR) => ({ source, checked: ADMISSION_CHECKED, year, status });
  return {
    universities: [{ id: universityId, name: seed.name, site: seed.site, country: seed.country[locale], city: seed.city[locale], note: '' }],
    programs: seed.programs.map((p) => ({
      id: newId(), universityId, title: p.title, unit: p.unit, field: p.field, language: p.language, years: p.years,
      tuition: p.tuition[locale], hsk: p.hsk[locale], english: p.english[locale], csca: p.csca[locale], sat: p.sat[locale], deadline: p.deadline[locale], note: p.note[locale],
      ...sourced(p.source, p.status),
    })),
    requirements: seed.requirements.map((r) => ({ id: newId(), universityId, kind: r.kind, text: r.text[locale], ...sourced(r.source, r.status, r.year === undefined ? ADMISSION_YEAR : r.year) })),
    deadlines: seed.deadlines.map((d) => ({ id: newId(), universityId, title: d.title[locale], date: d.date, note: d.note[locale], ...sourced(d.source) })),
    scholarships: seed.scholarships.map((s) => ({ id: newId(), universityId, kind: s.kind, title: s.title, text: s.text[locale], ...sourced(s.source) })),
    items: seed.items.map((i) => ({ id: newId(), universityId, group: i.group, kind: i.kind, title: i.title[locale], state: 'todo' as const, note: i.note?.[locale] ?? '', ...sourced(i.source, i.status) })),
    letters: [],
  };
}
