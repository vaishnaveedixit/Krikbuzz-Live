window.KRIKBUZZ_DEMO = {
  teams: [
    { id: "MI", name: "Mumbai Indians", short: "MI", players: ["Rohit Sharma", "Suryakumar Yadav", "Jasprit Bumrah", "Hardik Pandya", "Tilak Varma"] },
    { id: "CSK", name: "Chennai Super Kings", short: "CSK", players: ["MS Dhoni", "Ruturaj Gaikwad", "Ravindra Jadeja", "Shivam Dube", "Matheesha Pathirana"] },
    { id: "RCB", name: "Royal Challengers Bengaluru", short: "RCB", players: ["Virat Kohli", "Rajat Patidar", "Phil Salt", "Bhuvneshwar Kumar", "Yash Dayal"] },
    { id: "KKR", name: "Kolkata Knight Riders", short: "KKR", players: ["Ajinkya Rahane", "Rinku Singh", "Sunil Narine", "Andre Russell", "Varun Chakravarthy"] },
    { id: "IND", name: "India", short: "IND", players: ["Shubman Gill", "Virat Kohli", "Rohit Sharma", "Jasprit Bumrah", "Ravindra Jadeja"] },
    { id: "AUS", name: "Australia", short: "AUS", players: ["Steve Smith", "Travis Head", "Marnus Labuschagne", "Pat Cummins", "Mitchell Starc"] }
  ],

  matches: [
    {
      id: "demo-upcoming-1",
      competition: "Krikbuzz Demo League",
      home: "MI",
      away: "CSK",
      date: "Demo schedule",
      time: "7:30 PM",
      venue: "Wankhede Stadium, Mumbai",
      status: "UPCOMING"
    },
    {
      id: "demo-upcoming-2",
      competition: "Krikbuzz Demo League",
      home: "RCB",
      away: "KKR",
      date: "Demo schedule",
      time: "3:30 PM",
      venue: "M. Chinnaswamy Stadium, Bengaluru",
      status: "UPCOMING"
    },
    {
      id: "demo-upcoming-3",
      competition: "International Demo Series",
      home: "IND",
      away: "AUS",
      date: "Demo schedule",
      time: "9:00 AM",
      venue: "Demo International Ground",
      status: "UPCOMING"
    }
  ],

  results: [
    {
      id: "demo-result-1",
      competition: "Krikbuzz Demo League",
      home: "MI",
      away: "CSK",
      homeScore: "185/6",
      awayScore: "172/8",
      winner: "MI",
      margin: "Mumbai Indians won by 13 runs",
      nextMatch: "demo-next-1"
    },
    {
      id: "demo-result-2",
      competition: "Krikbuzz Demo League",
      home: "RCB",
      away: "KKR",
      homeScore: "160/7",
      awayScore: "164/5",
      winner: "KKR",
      margin: "Kolkata Knight Riders won by 5 wickets",
      nextMatch: "demo-next-2"
    }
  ],

  nextFixtures: [
    {
      id: "demo-next-1",
      competition: "Demo Championship",
      home: "MI",
      away: "RCB",
      date: "Demo schedule",
      time: "7:30 PM",
      venue: "Demo Championship Stadium",
      note: "Illustrative winner progression"
    },
    {
      id: "demo-next-2",
      competition: "Demo Championship",
      home: "KKR",
      away: "IND",
      date: "Demo schedule",
      time: "3:30 PM",
      venue: "Demo Championship Stadium",
      note: "Illustrative winner progression"
    }
  ]
};
