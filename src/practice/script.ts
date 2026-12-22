/**
 * Sample script written for Pickups. The translations were written by a model.
 * Order of translations: French, German, Spanish, Japanese, Arabic, Portuguese (Brazil).
 */
export interface PracticeLine {
  speaker: string;
  limit: string;
  notes: string;
  scene: string;
  master: string;
  translations: [fr: string, de: string, es: string, ja: string, ar: string, ptBr: string];
}

export const PRACTICE_NAME = "Harbour crane safety course";

export const PRACTICE_LANGUAGES = [
  { code: "fr", name: "French", charactersPerSecond: "16", rate: { currency: "EUR", perLine: "12.00", sessionMinimum: "85.00", perWord: "0.14" } },
  { code: "de", name: "German", charactersPerSecond: "15", rate: { currency: "EUR", perLine: "14.00", sessionMinimum: "95.00", perWord: "0.16" } },
  { code: "es", name: "Spanish", charactersPerSecond: "17", rate: { currency: "EUR", perLine: "11.00", sessionMinimum: "75.00", perWord: "0.12" } },
  { code: "ja", name: "Japanese", charactersPerSecond: "8", rate: { currency: "EUR", perLine: "18.00", sessionMinimum: "120.00", perWord: "0.20" } },
  { code: "ar", name: "Arabic", charactersPerSecond: "13", rate: { currency: "EUR", perLine: "15.00", sessionMinimum: "90.00", perWord: "0.15" } },
  { code: "pt-br", name: "Portuguese (Brazil)", charactersPerSecond: "16", rate: { currency: "EUR", perLine: "10.00", sessionMinimum: "70.00", perWord: "0.11" } },
] as const;

export const PRACTICE_BUDGET = { amount: "1500.00", currency: "EUR" };

/** Arabic and Portuguese stopped recording after this many lines. */
export const PARTLY_RECORDED = 8;

export const PRACTICE_LINES: PracticeLine[] = [
  { speaker: "Narrator", scene: "1", limit: "5", notes: "Warm, unhurried", master: "Welcome to the harbour crane safety course.",
    translations: ["Bienvenue dans la formation à la sécurité des grues portuaires.", "Willkommen zum Sicherheitskurs für Hafenkrane.", "Bienvenidos al curso de seguridad para grúas portuarias.", "港湾クレーン安全講習へようこそ。", "مرحبًا بكم في دورة السلامة الخاصة برافعات الميناء.", "Bem-vindo ao curso de segurança para guindastes portuários."] },
  { speaker: "Narrator", scene: "1", limit: "5", notes: "", master: "It takes about twenty minutes, and you can pause at any time.",
    translations: ["Elle dure environ vingt minutes et vous pouvez faire une pause à tout moment.", "Er dauert etwa zwanzig Minuten, und Sie können jederzeit pausieren.", "Dura unos veinte minutos y puede hacer una pausa cuando quiera.", "所要時間は約二十分です。いつでも一時停止できます。", "تستغرق نحو عشرين دقيقة، ويمكنك التوقف في أي وقت.", "Ele dura cerca de vinte minutos, e você pode pausar quando quiser."] },
  { speaker: "Instructor", scene: "2", limit: "5.5", notes: "", master: "Check your harnes before every shift, even if you wore it yesterday.",
    translations: ["Vérifiez votre harnais avant chaque poste, même si vous l'avez porté hier.", "Prüfen Sie Ihren Gurt vor jeder Schicht, auch wenn Sie ihn gestern getragen haben.", "Revise su arnés antes de cada turno, aunque lo haya usado ayer.", "昨日着用したハーネスでも、毎回の作業前に必ず点検してください。", "افحص حزام الأمان قبل كل وردية، حتى لو ارتديته بالأمس.", "Verifique seu cinto antes de cada turno, mesmo que o tenha usado ontem."] },
  { speaker: "Instructor", scene: "2", limit: "5", notes: "", master: "Look for cuts, loose stitching and bent buckles.",
    translations: ["Cherchez les coupures, les coutures lâches et les boucles tordues.", "Achten Sie auf Schnitte, lose Nähte und verbogene Schnallen.", "Busque cortes, costuras sueltas y hebillas dobladas.", "切れ目、縫い目のほつれ、バックルの曲がりを確認します。", "ابحث عن القطوع والخياطة المرتخية والأبازيم المنحنية.", "Procure cortes, costuras soltas e fivelas tortas."] },
  { speaker: "Instructor", scene: "2", limit: "5.5", notes: "Firm", master: "If anything looks wrong, tag it and tell your supervisor.",
    translations: ["En cas de doute, étiquetez-le et prévenez votre responsable.", "Wenn etwas nicht stimmt, kennzeichnen Sie ihn und informieren Sie die Aufsicht.", "Si algo no está bien, etiquételo y avise a su supervisor.", "異常があれば札を付け、監督者に知らせてください。", "إذا بدا أي شيء غير سليم، فضع عليه بطاقة وأبلغ مشرفك.", "Se algo parecer errado, etiquete-o e avise seu supervisor."] },
  { speaker: "Instructor", scene: "3", limit: "5", notes: "Stress the distance", master: "Stay at least ten metres from the crane while it is moving.",
    translations: ["Restez à dix mètres au moins de la grue lorsqu'elle se déplace.", "Halten Sie mindestens zehn Meter Abstand, solange der Kran fährt.", "Manténgase al menos a diez metros de la grúa mientras se mueve.", "クレーンの移動中は、十メートル以上離れてください。", "ابقَ على بعد عشرة أمتار على الأقل من الرافعة أثناء حركتها.", "Fique a pelo menos dez metros do guindaste em movimento."] },
  { speaker: "Instructor", scene: "3", limit: "4", notes: "", master: "Never walk under a load, not even for a second.",
    translations: ["Ne passez jamais sous une charge, même une seconde.", "Gehen Sie nie unter einer Last durch, auch nicht kurz.", "Nunca pase por debajo de una carga, ni un segundo.", "たとえ一瞬でも、荷の下を歩いてはいけません。", "لا تمشِ أبدًا تحت الحمولة، ولو لثانية واحدة.", "Nunca passe sob uma carga, nem por um segundo."] },
  { speaker: "Operator", scene: "3", limit: "4", notes: "Over radio", master: "Lifting now. Everyone clear of the yellow line.",
    translations: ["Levage en cours. Tout le monde derrière la ligne jaune.", "Ich hebe jetzt an. Alle hinter die gelbe Linie.", "Iniciando la elevación. Todos fuera de la línea amarilla.", "巻き上げます。全員、黄色い線から離れてください。", "نبدأ الرفع الآن. ليبتعد الجميع عن الخط الأصفر.", "Içando agora. Todos longe da linha amarela."] },
  { speaker: "Instructor", scene: "4", limit: "5.5", notes: "", master: "Only one person gives hand signals to the operator.",
    translations: ["Une seule personne fait les signaux de la main au grutier.", "Nur eine Person gibt dem Kranführer Handzeichen.", "Solo una persona hace señales manuales al operador.", "運転士に手で合図を送るのは一人だけです。", "شخص واحد فقط يعطي الإشارات اليدوية للمشغّل.", "Só uma pessoa faz sinais manuais para o operador."] },
  { speaker: "Instructor", scene: "4", limit: "4.5", notes: "", master: "Anyone can give the stop signal, at any time.",
    translations: ["N'importe qui peut donner le signal d'arrêt, à tout moment.", "Das Stoppsignal darf jeder geben, zu jeder Zeit.", "Cualquiera puede dar la señal de alto en cualquier momento.", "停止の合図は、誰でも、いつでも出せます。", "يمكن لأي شخص إعطاء إشارة التوقف في أي وقت.", "Qualquer pessoa pode dar o sinal de parada, a qualquer hora."] },
  { speaker: "Operator", scene: "4", limit: "4", notes: "Over radio", master: "I have lost sight of the signaller. Stopping.",
    translations: ["Je ne vois plus le chef de manœuvre. J'arrête.", "Ich sehe den Einweiser nicht mehr. Ich stoppe.", "He perdido de vista al señalista. Me detengo.", "合図者が見えません。停止します。", "لم أعد أرى مُعطي الإشارات. سأتوقف.", "Perdi o sinalizador de vista. Parando."] },
  { speaker: "Instructor", scene: "5", limit: "5.5", notes: "Key line of the course", master: "Stop work when the wind passes forty kilometres an hour.",
    translations: ["Arrêtez le travail quand le vent dépasse quarante kilomètres à l'heure.", "Stellen Sie die Arbeit ein, wenn der Wind vierzig Stundenkilometer übersteigt.", "Detenga el trabajo cuando el viento supere los cuarenta kilómetros por hora.", "風速が時速四十キロを超えたら、作業を中止してください。", "أوقف العمل عندما تتجاوز سرعة الرياح أربعين كيلومترًا في الساعة.", "Pare o trabalho quando o vento passar de quarenta quilômetros por hora."] },
  { speaker: "Instructor", scene: "5", limit: "5", notes: "", master: "The wind gauge is on the control room wall.",
    translations: ["L'anémomètre se trouve au mur de la salle de contrôle.", "Der Windmesser hängt an der Wand im Kontrollraum.", "El anemómetro está en la pared de la sala de control.", "風速計は管制室の壁にあります。", "مقياس الرياح معلّق على جدار غرفة التحكم.", "O medidor de vento fica na parede da sala de controle."] },
  { speaker: "Narrator", scene: "5", limit: "5", notes: "", master: "Rain alone does not stop work, but lightning does.",
    translations: ["La pluie seule n'arrête pas le travail, mais la foudre, si.", "Regen allein stoppt die Arbeit nicht, ein Gewitter schon.", "La lluvia por sí sola no detiene el trabajo, los rayos sí.", "雨だけでは中止しませんが、雷のときは中止します。", "المطر وحده لا يوقف العمل، لكن البرق يوقفه.", "Só a chuva não para o trabalho, mas os raios param."] },
  { speaker: "Instructor", scene: "6", limit: "5.5", notes: "", master: "In an emergency, press the red button and step back.",
    translations: ["En cas d'urgence, appuyez sur le bouton rouge et reculez.", "Drücken Sie im Notfall den roten Knopf und treten Sie zurück.", "En una emergencia, pulse el botón rojo y aléjese.", "緊急時は赤いボタンを押し、後ろに下がってください。", "في حالة الطوارئ، اضغط الزر الأحمر وتراجع إلى الخلف.", "Em uma emergência, aperte o botão vermelho e afaste-se."] },
  { speaker: "Instructor", scene: "6", limit: "4.5", notes: "", master: "Then call the harbour desk on channel nine.",
    translations: ["Appelez ensuite le poste du port sur le canal neuf.", "Rufen Sie dann die Hafenzentrale auf Kanal neun.", "Después llame a la oficina del puerto por el canal nueve.", "次に、チャンネル九で港湾事務所に連絡します。", "ثم اتصل بمكتب الميناء على القناة التاسعة.", "Depois chame a central do porto no canal nove."] },
  { speaker: "Operator", scene: "6", limit: "4", notes: "Calm", master: "Harbour desk, crane three. Emergency stop.",
    translations: ["Poste du port, ici grue trois. Arrêt d'urgence.", "Hafenzentrale, hier Kran drei. Not-Halt.", "Oficina del puerto, grúa tres. Parada de emergencia.", "港湾事務所、こちら三号クレーン。緊急停止。", "مكتب الميناء، الرافعة ثلاثة. توقف طارئ.", "Central do porto, guindaste três. Parada de emergência."] },
  { speaker: "Instructor", scene: "7", limit: "5.5", notes: "", master: "Park the crane, lock the cab and hand in the key.",
    translations: ["Garez la grue, verrouillez la cabine et rendez la clé.", "Parken Sie den Kran, schließen Sie die Kabine ab und geben Sie den Schlüssel ab.", "Aparque la grúa, cierre la cabina y entregue la llave.", "クレーンを停め、運転室を施錠し、鍵を返却します。", "أوقف الرافعة وأقفل المقصورة وسلّم المفتاح.", "Estacione o guindaste, tranque a cabine e entregue a chave."] },
  { speaker: "Narrator", scene: "7", limit: "4.5", notes: "", master: "You are ready for the short quiz.",
    translations: ["Vous êtes prêt pour le petit questionnaire.", "Sie sind bereit für das kurze Quiz.", "Ya está listo para el breve cuestionario.", "これで確認テストに進めます。", "أنت الآن جاهز للاختبار القصير.", ""] },
  { speaker: "Narrator", scene: "7", limit: "4", notes: "Smile", master: "Thank you, and stay safe out there.",
    translations: ["Merci, et restez prudents sur le terrain.", "Vielen Dank, und passen Sie auf sich auf.", "Gracias, y cuídese mucho ahí fuera.", "ありがとうございました。どうぞご安全に。", "شكرًا لكم، وابقوا سالمين.", ""] },
];

/** Line the practice points people to first. Four of six languages have recorded it. */
export const HIGHLIGHT = 11;

export interface PracticeProposal {
  verdict: "re_record" | "no_change";
  reason: string;
  draft: string | null;
}

/** Changes already saved as CS-1, with sample proposals so a verdict can be approved straight away. */
export const PRACTICE_CHANGES: { index: number; after: string; proposals: PracticeProposal[] }[] = [
  {
    index: 2,
    after: "Check your harness before every shift, even if you wore it yesterday.",
    proposals: ["French", "German", "Spanish", "Japanese", "Arabic", "Portuguese"].map((language) => ({
      verdict: "no_change", draft: null, reason: `The edit fixes the English spelling of "harness", which the ${language} line already gets right.`,
    })),
  },
  {
    index: 5,
    after: "Stay at least fifteen metres from the crane while it is moving.",
    proposals: [
      { draft: "Restez à quinze mètres au moins de la grue lorsqu'elle se déplace." },
      { draft: "Bitte halten Sie immer mindestens fünfzehn Meter Abstand, solange der Kran in Bewegung ist." },
      { draft: "Manténgase al menos a quince metros de la grúa mientras se mueve." },
      { draft: "クレーンの移動中は、十五メートル以上離れてください。" },
      { draft: "ابقَ على بعد خمسة عشر مترًا على الأقل من الرافعة أثناء حركتها." },
      { draft: "Fique a pelo menos quinze metros do guindaste em movimento." },
    ].map(({ draft }) => ({ verdict: "re_record", draft, reason: "The safe distance changed from ten to fifteen metres, so the recorded number is wrong." })),
  },
];
