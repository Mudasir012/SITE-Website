// ---------------------------------------------------------------------------
// Competition lineup for CITE 2026. Society names are intentionally omitted —
// each entry includes its slug, category, overview, breakdown, and rules.
// ---------------------------------------------------------------------------
const photo = (id) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=600&h=600&fit=crop`;

const sharedInfo = {
  fee: 'To be announced',
  prize: 'To be announced',
  winnerPrize: 'To be announced',
  runnerUpPrize: 'To be announced',
  venue: 'CUI Abbottabad (Room TBA)',
  timings: 'December 12, 2026 · 9:00 AM — 5:00 PM',
  duration: '1 Day',
  format: 'On-site judging',
  eligibility: 'Degree students',
  contactEmail: 'cite@cuiatd.edu.pk',
};

const csBreakdown = [
  { phase: 'Morning', title: 'Briefing & Problem Release' },
  { phase: 'Midday', title: 'Designing & Building' },
  { phase: 'Afternoon', title: 'Submission & Code Freeze' },
  { phase: 'Evening', title: 'Judging & Live Demos' },
];

const gamingBreakdown = [
  { phase: 'Morning', title: 'Check-in & Bracket Draw' },
  { phase: 'Midday', title: 'Qualifier & Group Rounds' },
  { phase: 'Afternoon', title: 'Knockout Semi-Finals' },
  { phase: 'Evening', title: 'Grand Finals & Awards' },
];

export const competitionCategories = [
  {
    code: 'A',
    title: 'Computer Science Competitions',
    events: [
      {
        slug: 'ai-ml',
        fee: 'PKR 1,500 / team',
        name: 'AI ML',
        image: photo(8294605),
        teamSize: '2 – 3 members',
        roles: ['ML Engineer', 'Data Scientist', 'Presenter'],
        description:
          'Build, train, and evaluate machine learning or AI solutions against a real-world dataset released on spot. Teams are judged on model accuracy, feature engineering, interpretability, and practical deployment.',
        breakdown: csBreakdown,
        rules: [
          'Task & Time Window: Participants must fine-tune a provided pre-trained model using a supplied classification dataset within a strict 4-hour window.',
          'Compute Environment: Training and inference must use CPU-only computing.',
          'Evaluation Criteria: Scoring is based on hidden-test precision, recall, and F1 score, with an additional penalty for the train-test generalization gap. Participants must also submit a brief written diagnosis of overfitting or underfitting.',
          'Internet & AI Policy: Internet access and AI assistance are permitted. Teams must explicitly document their use of AI tools in the final write-up.',
        ],
      },
      {
        slug: 'on-spot-programming',
        fee: 'PKR 1,500 / team',
        name: 'On-Spot Programming',
        image: photo(34803985),
        teamSize: '1 – 3 members',
        roles: ['Algorithmist', 'Coder', 'Debugger'],
        description:
          'A high-pressure competitive programming showdown testing algorithmic thinking, data structures, and speed. Solve a curated set of multi-difficulty problems before the clock runs out.',
        breakdown: csBreakdown,
        rules: [
          'Team Composition: Participants may register individually or in teams of up to three members.',
          'Hardware & Environment: Each team will be assigned one lab computer. Personal laptops are strictly not allowed.',
          'Supported Languages: C, C++, Java, and Python.',
          'Prohibited Items: Mobile phones, USB drives, AI tools, and external internet access are strictly prohibited.',
          'Submissions & Scoring: Participants may update their solutions before the deadline; only the latest submission will be evaluated. Submissions will not be accepted after the deadline. Scoring is based on test cases passed and official evaluation criteria.',
          'Conduct: Cheating, unauthorized collaboration, or rule violations result in disqualification. Participants must follow all instructions from organizers and judges.',
        ],
      },
      {
        slug: 'web-development',
        fee: 'PKR 1,500 / team',
        name: 'Web Development',
        image: photo(326514),
        teamSize: '2 – 3 members',
        roles: ['Frontend Developer', 'Backend Developer', 'UI Designer'],
        description:
          'Design and ship a responsive, functional web application around the announced competition theme. Clean architecture, accessibility, responsiveness, and working features matter most.',
        breakdown: csBreakdown,
        rules: [
          'Format, Team & Schedule: Team-based hackathon (2-3 members per team; one nominated representative) on 12 December 2026 with a 4-hour development window from theme announcement to submission, followed by a 3-minute presentation and live demo.',
          'Permitted Technologies: Any tools are allowed as long as the final submission follows all rules, including Frontend (HTML, CSS, JavaScript, React, Next.js, Vue, Angular, Bootstrap, Tailwind CSS), Backend (Node.js, Express, PHP, Laravel, Python, Django, Flask), CMS/builders (WordPress, Elementor, Gutenberg, Webflow, etc.), AI tools (ChatGPT, Claude, Gemini, GitHub Copilot, Cursor, Lovable, Bolt, v0, etc.), and Figma, databases, APIs, libraries, plugins, and hosting platforms. Entries are judged on the final product rather than the tech stack used.',
          'Development & Originality Rules: All work must be developed during the 4-hour competition; pre-existing complete websites or projects are not allowed as original entries. Templates and themes must be meaningfully customized, and major third-party templates, themes, and plugins must be disclosed when requested. Plagiarism, unauthorized access, interference with other teams, or tampering/misrepresentation may result in disqualification.',
          'Submissions & Presentation: Teams must submit their project name and brief description, live publicly accessible URL, complete source code, tech stack/tools used, and team member names before the deadline (both live site and source code must be submitted on time). A working demonstration and Q&A follow the presentation.',
          'Judging Criteria (100%): Functionality & Features 25%, UI/UX Design 20%, Creativity & Originality 15%, Problem-Solving 15%, Technical Implementation 15%, Presentation & Demonstration 10%.',
        ],
      },
      {
        slug: 'mobile-application-development',
        fee: 'PKR 1,500 / team',
        name: 'Mobile Application Development',
        image: photo(3471423),
        teamSize: '2 – 3 members',
        roles: ['Designer', 'Mobile Developer'],
        description:
          'The ultimate battleground for mobile builders. Participants design, develop, and present a functional Android or cross-platform mobile application tailored to the given theme.',
        breakdown: csBreakdown,
        rules: [
          'Overview & Team Size: Inter-university and campus technical competition in teams of 2-3 members, challenging participants to build and showcase practical, innovative mobile solutions to real-world problems.',
          'Supported Technologies & Deliverable: Applications may be built with Flutter, Android development technologies, or other approved frameworks. Teams must present and demonstrate a functional mobile application and submit pre-event registration and project information as required.',
          'Pitch, Demo & Q&A: Each team delivers a live demonstration and explanation of the app’s purpose, features, technology stack, and practical value in 5-7 minutes, followed by a Q&A session with the judges.',
          'Awards & Conduct: Trophies/prizes and certificates are awarded for First, Second, and Third place. Participants must follow venue, equipment, and organizer instructions; judging panels’ decisions are final.',
          'Evaluation Criteria (100%): Functionality and Implementation 25%, Innovation and Originality 20%, UI/UX and User Experience 20%, Problem-Solving and Practical Value 20%, Presentation and Explanation 15%.',
        ],
      },
      {
        slug: 'ui-ux-design',
        fee: 'PKR 1,500 / team',
        name: 'UI/UX Design',
        image: photo(196646),
        teamSize: '1 – 2 members',
        roles: ['UX Researcher', 'UI Designer'],
        description:
          'Craft intuitive user flows, wireframes, and high-fidelity interactive prototypes for a real product brief revealed on event day. Clarity, usability, and visual polish take center stage.',
        breakdown: csBreakdown,
        rules: [
          'Follow Instructions: Listen to and follow all instructions from event leads, hosts, volunteers, and judges.',
          'Team Participation: Team competition of 1 to 2 members. Team members cannot be changed on the day.',
          'Original Work: All work must be created by your own team. Copying, sharing work, or disturbing other teams is prohibited.',
          'Laptop Use: Bring at least one laptop and charger per team (for Figma work only). Both members may collaborate in one shared Figma file.',
          'Figma Only: Create the final design in Figma within one shared team file. Starter frames, free icons, and free images are permitted.',
          'No Shortcuts: Pre-made templates, old projects, and AI tools that generate complete designs or screens are strictly prohibited.',
          'Random Brief: Each team receives a random design brief and persona in a sealed envelope; no swaps or changes are allowed.',
          'Stay Anonymous: Do not write any team member’s name on the work; judges evaluate by team number only.',
          'Submit on Time: Submit one entry through the official Google Form, including your team number. After a 2-minute grace period, a penalty of 5 points per minute will apply. Submissions more than 10 minutes late will not be accepted.',
          'Check-In & Duration: Check in at 10:00 AM sharp. Teams have 2 hours to complete their designs.',
          'Workflow: Spend the first 10 minutes sketching on paper, then move to the Figma starter file. Name your persona in your short written explanation.',
          'Deliverables: Design 4 clickable mobile screens (Start, Results, Details, and Action & Confirmation) linked into a working prototype, accompanied by a short explanation of design choices and trade-offs.',
          'Gallery Walk: After submission, keep prototypes open on team laptops for visitor testing and People’s Choice voting (teams cannot vote for themselves). Decisions of judges and hosts are final.',
        ],
      },
      {
        slug: 'poster-designing',
        fee: 'PKR 1,000 / person',
        name: 'Poster Designing',
        image: photo(6620960),
        teamSize: 'Individual',
        roles: ['Graphic Designer', 'Visual Storyteller'],
        description:
          'Translate a technical or social theme into a striking, print-ready visual poster within the competition window. Evaluated on typography, composition, originality, and message clarity.',
        breakdown: csBreakdown,
        rules: [
          'Format & Schedule: Individual, on-spot competition at the Computer Lab (proposed 09:00 AM to 02:30 PM, with 2 hours of active design time after the technology-linked theme is announced). Teams are not permitted. Participants must bring a student ID card and a laptop with their preferred design software ready.',
          'Specs & Deliverables: Original poster sized A3 portrait (297 x 420 mm) at 150 DPI, submitted in both PNG and PDF formats before the deadline (late files are not judged). Entries must display CITE 2026 logo.',
          'Originality, Tools & Conduct: All work must be created during the competition window; pre-made designs or existing projects result in disqualification. Any design software (such as Photoshop, Illustrator, Canva, Figma, or CorelDRAW) and open-licence images, icons, or fonts are allowed, but full AI-generated images or designs are prohibited. Content must avoid political, religious, offensive, or privacy-violating material, and files are anonymized with entry numbers prior to judging.',
          'Judging Criteria (100 Marks): Each entry is scored out of 100 by a three-member panel (averaged across judges): Creativity and originality 30, Relevance to the theme 25, Layout and composition 20, Colour and typography 15, Overall message and impact 10.',
          'Tie-Breaker & Decisions: Ties are broken by the higher score in Creativity and originality. Judges’ decisions are final; any concerns should be raised politely with the organizing committee on the same day.',
        ],
      },
      {
        slug: 'tech-quiz',
        fee: 'PKR 1,500 / team',
        name: 'Tech Quiz',
        image: photo(5428833),
        teamSize: '3 – 3 members',
        roles: ['Quizzer', 'CS Generalist'],
        description:
          'A fast-paced multi-round trivia and logic challenge covering computer science fundamentals, programming, cybersecurity, tech history, and emerging industry trends.',
        breakdown: [
          { phase: 'Morning', title: 'Check-in & Written Screening' },
          { phase: 'Midday', title: 'Buzzer & Rapid-Fire Rounds' },
          { phase: 'Afternoon', title: 'Visual & Code-Output Round' },
          { phase: 'Evening', title: 'Final Tie-Breaker & Awards' },
        ],
        rules: [
          'Event Overview: Open to teams of 3 members (3rd semester or senior; capped at 20 teams).',
          'Question Content: Approximately 60% core CS subjects (Operating Systems, Computer Networks, Software Engineering, OOP, Computer Architecture, Algorithms & Data Structures, Databases, AI, Web Development), 30% logical reasoning, and 10% general technology.',
          'Round 1 (MCQs): 30 written MCQs in a 30-minute screening session (40 minutes total). All (max 20); top 8 advance. +1 per correct; no negative marking. Qualifier only.',
          'Round 2 (Technical): Oral; 5 questions/team in turns (one pass allowed per five questions). Top 8. +10 per correct (including passes). Weight 30%.',
          'Round 3 (Buzzer): Approximately 20 rapid-fire buzzer questions via BuzzIn.Live (physical backup). Top 5. +10 per correct; no negative marking. Weight 30%.',
          'Final Round: Individual oral/on-screen draw (1 Easy, 2 Medium, 1 Hard per member). Top 3 (9 players). Easy 5, Med 10, Hard 15 (max 40/player). Weight 40%.',
          'Phones, smartwatches, and notes are strictly prohibited in all rounds (only organizer-supplied buzzer devices are allowed).',
          'In Rounds 1-3, teammates may confer quietly; in the Final Round, members sit separately and answer alone without communication or signaling.',
          'In buzzer rounds, answering before recognition by the Quiz Master forfeits the question; wrong answers reopen the question to remaining teams.',
          'Ties at qualifying cut-offs or podium positions are settled via 3-5 additional equal questions, followed by sudden death if still tied. The Quiz Master’s and judges’ decisions are final.',
        ],
      },
      {
        slug: 'idea-pitching',
        fee: 'PKR 1,500 / team',
        name: 'Idea Pitching',
        image: photo(7653999),
        teamSize: '1 – 3 members',
        roles: ['Product Lead', 'Business Strategist', 'Tech Architect'],
        description:
          'Pitch a tech-driven startup or social innovation idea to a panel of industry mentors and faculty judges. Prove the problem, market fit, technical feasibility, and execution roadmap.',
        breakdown: [
          { phase: 'Morning', title: 'Deck Check & Pitch Order' },
          { phase: 'Midday', title: 'Preliminary Pitch Sessions' },
          { phase: 'Afternoon', title: 'Mentor Feedback & Refinement' },
          { phase: 'Evening', title: 'Finalist Stage Pitches' },
        ],
        rules: [
          'Team Composition & Eligibility: Teams of 1 to 3 members. Each participant may join only one team. Team details, idea title, and a one-paragraph summary must be submitted before registration closes; no roster changes are permitted afterward.',
          'Originality: Ideas (startup, product, service, or solution) must be original and address a real problem. Plagiarism, fabricated data, or offensive/illegal concepts result in penalties or disqualification.',
          'Pitch Format & Timing: Pitching order is set by random draw. Each team has 8 minutes to pitch (warning bell at 7:30; final bell at 8:00), followed by a 4-minute Q&A session with the judges. Bilingual pitching (English/Urdu) is permitted. Exceeding the time limit will result in mark deductions.',
          'Materials: Optional slide deck (maximum 8 slides, submitted in PDF or PPTX by the announced deadline). Prototypes, demos, and team-supplied props are allowed within the pitch window.',
          'Judging Criteria (100 Marks): Problem & Solution Clarity (20), Innovation & Originality (20), Feasibility & Business Viability (20), Presentation & Communication (15), Q&A Handling (15), and Use of Time & Materials (10).',
        ],
      },
      {
        slug: 'reel-making',
        fee: 'PKR 1,500 / team',
        name: 'Thematic Reel Making',
        image: photo(29043650),
        teamSize: '2 – 3 members',
        roles: ['Director', 'Videographer', 'Editor'],
        description:
          'Capture the energy, stories, and behind-the-scenes moments of CITE 2026 in a crisp vertical short-form video edited and delivered before the closing showcase.',
        breakdown: [
          { phase: 'Morning', title: 'Theme & Prompt Briefing' },
          { phase: 'Midday', title: 'On-Campus Filming' },
          { phase: 'Afternoon', title: 'Editing & Color Grading' },
          { phase: 'Evening', title: 'Submission & Screening' },
        ],
        rules: [
          'Theme: The assigned theme will be announced at the start of the competition. The reel must clearly reflect the given theme.',
          'Equipment & Editing: Teams must bring their own camera/phone, laptop, storage, and other required equipment. Any editing software may be used, and teams are responsible for having their required software and equipment ready.',
          'Time Limit: Teams will have 5 hours to plan, shoot, edit, and submit their reel. There will be 2 rounds for this.',
          'Duration: The final reel must be exactly 60 seconds or more.',
          'Format & Resolution: The reel must be vertical (9:16) and submitted in MP4 format using H.264 encoding. Minimum resolution is 1080 x 1920; 4K is permitted.',
          'Originality & Teamwork: All footage must be created by the participating team during the competition. Pre-recorded footage, templates, or previously created projects are not allowed. Only registered team members may participate in filming, editing, and production.',
          'Submission: The final file must be submitted before the announced deadline. Late submissions may be disqualified.',
          'Filming Restrictions & Prohibited Content: Participants must follow all campus filming permissions, safety requirements, and organizer instructions. Content that is offensive, discriminatory, defamatory, explicit, unsafe, or violates another person’s privacy is strictly prohibited.',
          'Judging & Tie-Breakers: Submissions will be evaluated on Storytelling, Audio & Sound, Visuals/Editing & Pacing, Originality, Creativity, and Theme Relevance, with theme relevance given significant consideration. Teams will be ranked by total scores, and the Judging Panel may award Winner and runner-up. In case of a tie, the Judging Panel will decide the winner, if necessary, through a short reel with limited time. Decisions of the Judging Panel are final.',
          'Attendance & Participation: All registered teams must report to the venue at the designated time; late arrival may result in a penalty or disqualification subject to the Event Leads’ decision. Teams are expected to remain present throughout the competition unless granted permission by the Event Leads, and absence or withdrawal without prior notice may be treated as forfeiture of participation.',
        ],
      },
    ],
  },
  {
    code: 'B',
    title: 'Fun, E-Gaming and Other Competitions',
    events: [
      {
        slug: 'gta-6',
        fee: 'PKR 500 / person',
        name: 'GTA VI Showdown',
        // An exhibition stall, not a competition — no registration.
        kind: 'stall',
        image: photo(15393003),
        teamSize: 'Solo',
        roles: ['Player'],
        description:
          'Step into high-octane challenge runs and custom arcade trials in this crowd-favorite gaming showcase. Precision, speed, and composure under pressure decide the winner.',
        breakdown: gamingBreakdown,
        rules: [
          'Station Setup & Slots: Single-player showcase on event-provided PlayStation 5 consoles. Seats are limited; participants must check in on arrival to claim an assigned slot.',
          'Session Duration: Each hands-on slot lasts 30 minutes for open play and exploration within the scheduled window.',
          'Fair Play & Conduct: Altering difficulty, HUD, or accessibility settings beyond approved defaults, using cheats or exploits, or disruptive conduct is prohibited. Organizers and moderators may end a session early or reassign slots for rule violations or to stay on schedule.',
          'Booth Etiquette: Use event-supplied controllers (or organizer-approved wired controllers). Spectators must stay behind marked barriers and avoid interfering with active players.',
        ],
      },
      {
        slug: 'baby-shark',
        fee: 'PKR 1,500 / team',
        name: 'Baby Shark',
        image: photo(32370584),
        teamSize: '2 – 3 members',
        roles: ['Team Player', 'Strategist'],
        description:
          'A high-energy campus fun-arena challenge packed with quick reflexes, team coordination, and surprise mini-games designed to keep the crowd cheering.',
        breakdown: gamingBreakdown,
        rules: [
          'Concept & Evaluation: Teams develop and pitch an intentionally impractical, unconventional, or fictional business idea in a convincing, professional manner. Rather than real-world feasibility, judging focuses on creativity, storytelling, communication, persuasion, strategic framing, teamwork, and adaptability.',
          'Pre-Event Idea Submission: Teams must submit a brief description of their idea at least two days prior to the event for review. Submissions must be appropriate, respectful, and aligned with university and CITE guidelines; inappropriate concepts may be rejected.',
          'Visual Aids, Props & Participation: Only limited visual aids (either one slide deck or one poster) and safe props are permitted. All team members should actively participate in the presentation, and teams must strictly follow allotted time limits.',
          'Conduct, Decisions & Fees: Presentations must remain respectful and appropriate; offensive or inappropriate content results in disqualification. Judges’ decisions are final and binding, and registration fees are non-refundable, including in cases of disqualification or technical issues beyond the organizers’ control.',
        ],
      },
      {
        slug: 'mafia-wars',
        fee: 'PKR 500 / player',
        name: 'Mafia Wars',
        image: photo(4691567),
        teamSize: 'Solo (10 players per round)',
        roles: ['Detective', 'Strategist', 'Bluffer'],
        description:
          'Outwit, persuade, and survive in CITE’s live social-deduction arena. Read the room, form alliances, and uncover the hidden Mafia before your team is eliminated.',
        breakdown: gamingBreakdown,
        rules: [
          'Game Objective: Mafia Wars is a social-deduction game in which players use observation, discussion, investigation, and voting to identify the Mafia, while the Mafia secretly select one player for elimination during each night phase.',
          'Player Roles (10 Players per Round): Mafia 3 (secretly agree on one player to eliminate each night), Doctor 1 (protect one player each night, including themselves; the same player may be protected on consecutive nights), Detective 1 (investigate one player each night; the Game Master confirms whether the player is Mafia), Civilians 5 (identify and eliminate Mafia members through discussion and voting).',
          'Before Play: The Game Master prepares and shuffles 10 role cards (3 Mafia, 1 Doctor, 1 Detective, and 5 Civilians) and gives one face-down card to each player.',
          'Night Phase: All players close their eyes; the Mafia silently select a target, the Doctor chooses one player to protect, and the Detective investigates one player.',
          'Investigation: The Game Master silently tells the Detective whether the selected player is Mafia.',
          'Day Phase: The Game Master announces the night result; if the Doctor protected the Mafia’s target, nobody is eliminated.',
          'Discussion: All living players have two minutes to discuss suspicions and defend themselves respectfully.',
          'Voting & Ties: Each living player casts one vote, and the player with the most votes is eliminated. In case of a tie, a final revote is held between tied players; if the tie remains, nobody is eliminated.',
          'Winning Conditions: Civilians Win: All Mafia members have been eliminated. Mafia Win: The number of living Mafia members equals or exceeds the number of living non-Mafia players.',
          'Registration & Time Slots: Only officially registered participants are eligible to play. Players must report to the registration desk before their assigned slot and be present when their game begins. Late arrivals will not be accommodated and may forfeit their slot without delaying the schedule; rescheduling for missed slots is not guaranteed.',
          'Secrecy & Night Conduct: Keep role cards secret (do not reveal, show, exchange, or photograph them) and keep eyes closed during the Night phase unless called by the Game Master. Mafia members must act silently without revealing sounds or gestures.',
          'Eliminated Players & External Aid: Eliminated players must remain silent and may not vote, give hints, or influence the game. Cheating, external communication, using phones for game assistance, and interfering with other players are strictly prohibited.',
          'Decorum & Authority: Personal attacks, harassment, intimidation, and physical contact are strictly prohibited. Follow all instructions from the Game Master and organizers; the Game Master’s gameplay decisions are final, and rule violations may result in removal from the game.',
          'Suggested Round Timing: Role distribution and instructions 2 minutes, Night phase about 1 minute, Morning announcement 30 seconds, Discussion 2 minutes, Voting 1 minute. The Game Master controls each phase, announces outcomes, and ensures the rules are followed; phase transition times may be adjusted to keep the event on schedule.',
        ],
      },
      {
        slug: 'english-debate',
        fee: 'PKR 1,000 / team',
        name: 'Parliamentary Debates',
        image: `${import.meta.env.BASE_URL}debate.jpg`,
        teamSize: '1 – 4 members',
        language: 'English & Urdu',
        roles: ['Speaker', 'Rebuttalist', 'Points of Information (POI) Participation'],
        description:
          'Articulate compelling arguments on technology, ethics, and society in structured parliamentary-style rounds judged on logic, delivery, rebuttal strength, and poise.',
        breakdown: [
          { phase: 'Single Session', title: 'One Continuous Session' },
        ],
        winnerPrize: 'To be announced',
        runnerUpPrize: 'To be announced',
        bestSpeakerAward: 'To be announced',
        rules: [
          'Structure & Side Allocation: Two sides, Government (supports motion) and Opposition (challenges motion), speaking in alternating order in one continuous session. Sides are assigned via a transparent random draw by Event Leads one day before the competition; no side changes without exceptional permission.',
          'Motion & Preparation: The debate motion is announced one day prior. Research, facts, statistics, and logical arguments are encouraged; fabricated statistics incur penalties.',
          'Speaking Time: Each speaker receives 3 minutes (warning bell at 2:30; final bell at 3:00). Exceeding the time limit incurs mark deductions.',
          'Points of Information (POIs): Offered only during opposing speeches after the first 30 seconds and before the final 30 seconds by standing and saying “Point of Information” or “POI.” Maximum 2 POIs offered per speaker; accepted POIs must not exceed 15 seconds.',
          'Adjudication: Evaluated by an independent Adjudication Panel on argument strength, logic, rebuttals, evidence, POI handling, delivery, and parliamentary decorum. Awards are given to the Winning Side and Best Speaker (highest individual score on the winning side).',
        ],
      },
      {
        slug: 'mind-over-matter',
        fee: 'PKR 1,500 / team',
        name: 'Mind over Matter',
        image: photo(6599554),
        teamSize: '2 – 4 players',
        roles: ['Puzzle Solver', 'Lateral Thinker'],
        description:
          'A brain-bending gauntlet of logic puzzles, riddles, pattern recognition, and lateral-thinking challenges that reward sharp observation and calm problem solving.',
        breakdown: gamingBreakdown,
        rules: [
          'Compliance: Players must strictly follow all instructions and rules provided by the event management team.',
          'Sequential Progression: The game follows a sequential checkpoint-to-checkpoint format, requiring teams to progress in order from one checkpoint to the next.',
          'Final Result Ratio (1:1): A 1:1 ratio determines the final result, balancing points earned from completion time equally with points gained from completing tasks, minigames, and questionnaires.',
          'Checkpoint Scoring Breakdown: Activity points at checkpoints are divided into 60% from questionnaires and 40% from tasks and minigames.',
          'Mid-Game Eliminations: Elimination rounds will take place during the game based on checkpoint performance and cutoffs.',
          'Restricted Checkpoint Zone: A boundary will be marked at each checkpoint beyond which only the Team Captain is permitted to enter. If any other team member crosses this boundary, the team will face a point penalty or immediate elimination.',
          'Full Completion & Questionnaire Drop-Box: Every team must complete all tasks and minigames and write/mark an answer for every question (no blank responses) before submitting; teams that fail to complete these are ineligible to drop or hand over their sheet. Team Captains must double-check all answers before depositing their questionnaire into the designated collection box at the checkpoint, after which it cannot be retrieved or altered.',
          'Task Verification & Proof of Completion: All practical tasks and minigames must be confirmed by HQ, and teams must retain photo/video proof of task completion in case a task is marked incomplete or incorrect.',
          'Reporting Eliminations & Completions: All eliminated teams, as well as teams that have completed the course, must immediately report to the designated holding area (to be announced on event day).',
          'Dispute & Issue Reporting: If players encounter any problem, dispute, or disturbance affecting their event experience, they must report it to HQ immediately.',
          'Results & Waiting Period: Final results will be announced 30 minutes after the last team finishes, with light entertainment arranged during the tallying period.',
          'Zero-Tolerance Policy: Any rule violations, cheating, misbehavior, or breach of discipline will result in automatic disqualification.',
          'Submission Completion Verification: Event management and marshals must confirm that a team has completed their questionnaire sheet, task, and minigame before allowing them to drop or hand over their sheet.',
          'No Unauthorized Assistance: Event management members are strictly prohibited from giving hints or answers to players beyond the official instructions. Any violation will result in a fine/penalty for the management member and automatic elimination for the assisted team.',
          'Restricted Phone Usage: Event managers and marshals may not use mobile phones during active gameplay unless handling an emergency or receiving official instructions. Using a phone to assist any team will result in a fine/penalty.',
        ],
      },
      {
        slug: 'pubg',
        fee: 'PKR 1,500 / team',
        name: 'PUBG',
        image: photo(4526481),
        teamSize: 'Squad (4 members)',
        roles: ['IGL', 'Assaulter', 'Sniper', 'Support'],
        description:
          'Drop into custom tournament lobbies and battle top student squads across Erangel and Miramar. Placement points and eliminations determine who takes the chicken dinner.',
        breakdown: gamingBreakdown,
        rules: [
          'Tournament Format: 16 squads (4 players per squad; 64 players total) compete together across 4 matches (4 rooms) in Squad TPP mode. Maps: Erangel, Miramar, Rondo, Erangel.',
          'Scoring System: Total Score = Placement Points + Elimination Points (1 point per elimination). Placement points: 1st 10, 2nd 6, 3rd 5, 4th 4, 5th 3, 6th 2, 7th-8th 1.',
          'Match Rules: Only registered players may participate (no unauthorized substitutes). Hacks, cheats, teaming, and sharing room credentials with unregistered players are strictly prohibited. Matches continue if a player disconnects unless announced otherwise. Score disputes must be reported within 5 minutes of result posting.',
        ],
      },
      {
        slug: 'tekken-8',
        fee: 'PKR 1,000 / player',
        name: 'Tekken 8',
        image: photo(30512715),
        teamSize: 'Solo',
        roles: ['Fighter'],
        description:
          '1v1 double-elimination fighting game brackets on stage. Lock in your main, read your opponent’s frames, and claim the King of Iron Fist title at CITE 2026.',
        breakdown: gamingBreakdown,
        rules: [
          'Attendance & Capacity: Capped at 32 players. Check-in is at 10:00 AM sharp; late arrivals receive an automatic walkover without refund.',
          'Bracket & Match Settings: 32-player 1v1 single-elimination bracket (Players 1-16 on PC 1; Players 17-32 on PC 2; top 4 from each advance to the 8-player Grand Final). All series are Best of 3 matches (Best of 3 rounds per match, 60-second timer, Random Stage Select).',
          'Character & Side Rules: Match winners are character-locked for the next match in the series; losers may switch. Side selection is decided by agreement or coin toss/RPS; double-blind picks may be requested for Match 1.',
          'Hardware & Pauses: Wired gamepads, arcade sticks, and leverless controllers are allowed; macros, turbo, and scripts are banned. Wireless users must unpair immediately after their series. Pausing mid-round forfeits the current round. Mid-match coaching is prohibited.',
        ],
      },
      {
        slug: 'fc-fifa',
        fee: 'PKR 1,000 / player',
        name: 'FC (FIFA)',
        image: photo(1174746),
        teamSize: 'Solo',
        roles: ['Manager / Player'],
        description:
          'Knockout football action on the pitch. Pick your club, dial in your tactics, and outscore rivals in head-to-head matches leading to the CITE championship final.',
        breakdown: gamingBreakdown,
        rules: [
          'Tournament Format: The tournament will be played online in a 1 vs 1 knockout format: the winner advances, and the loser is eliminated. The bracket and match schedule will be decided by a random draw and shared in the official WhatsApp group. Only registered participants may play, using their own account and device. No substitutions after registration closes.',
          'Match Settings: Matches will be played as Online Friendlies on the game version and platform announced by the Event Leads. 4 minutes per half, Normal game speed, default rules. Any club or national team may be used; no Ultimate Team squads. Players must add each other and start the match themselves at the scheduled time.',
          'Match Rules: If a match is drawn, Extra Time followed by a Penalty Shoot-out will decide the winner. If a player disconnects, the remaining time will be replayed and goals already scored will carry over. Lag is not a valid reason for a rematch. Deliberately disconnecting or quitting a match will result in a forfeit. The winner must send a screenshot of the final score to the Organizers within 10 minutes of the match.',
          'Conduct and Attendance: A player who is not online within 10 minutes of the scheduled time will lose by walkover. Abusive messages, cheating, glitch exploiting, or playing from another person’s account may lead to a forfeit or disqualification. Disputes must be reported to the Organizers with proof (screenshot or recording). The decision of the Event Leads will be final.',
        ],
      },
      {
        slug: 'auto-show',
        fee: 'PKR 1,000 / car',
        name: 'Auto Show',
        // A registrable solo event: one exhibitor registers one vehicle.
        kind: 'competition',
        vehicleEntry: true,
        image: photo(40206185),
        teamSize: 'Vehicle Entry',
        roles: ['Owner / Exhibitor'],
        description:
          'Showcase custom builds, classic rides, and standout bikes on campus. Judged on aesthetics, detailing, audio/modifications, and crowd appeal.',
        breakdown: [
          { phase: 'Morning', title: 'Vehicle Staging & Inspection' },
          { phase: 'Midday', title: 'Public Exhibition & Photos' },
          { phase: 'Afternoon', title: 'Category Judging' },
          { phase: 'Evening', title: 'Best-in-Show Awards' },
        ],
        rules: [
          'The event is strictly display only.',
          'Drifting, burnouts, or donuts are strictly prohibited on campus.',
          'Participating vehicles must be modified (no stock vehicles allowed).',
          'Drivers must register their vehicles in advance; on-spot registration on event day is not available.',
          'Vehicles will be evaluated by both judges and the audience to determine final rankings and “The Car of the Day.”',
          'Drivers must carry their original CNIC on the day of the event.',
          'The organizing committee reserves the right to reject any vehicle from participating.',
          'External participants (outside CUI Abbottabad) must provide a current CUI Abbottabad student as their reference during registration.',
        ],
      },
    ],
  },
];

export const events = competitionCategories.flatMap(({ code, title, events: categoryEvents }) =>
  categoryEvents.map((item, idx) => ({
    ...sharedInfo,
    ...item,
    category: title,
    code,
    eventCode: `CITE-${code}${String(idx + 1).padStart(2, '0')}`,
  }))
);

export function getEventBySlug(slug) {
  return events.find((item) => item.slug === slug) || null;
}
