import { type JobCard, JobCardPriority, JobCardStatus, LocationLevel, ZoneCategory, ZoneType } from "../sceneiq/models/jobCardList";

// Static SceneIQ job cards in the v2 flat shape, returned when the mock toggle is on
// (?mock=true or DA_SCENEIQ_MOCK_DATA) so the FE can develop without the timescale DB.
export const MOCK_JOB_CARD_LIST: JobCard[] = [
  {
    id: "019ef88d-b649-7708-9682-8cb142ae99fe",
    siteId: "9999",
    sensorId: "MOCKCAM01-a",
    title: null,
    cardType: "exclusion_zones",
    status: JobCardStatus.Active,
    priority: JobCardPriority.High,
    createdAt: "2026-06-24T07:34:57.353Z",
    location: [
      { id: "9998", label: "Mock Org", level: LocationLevel.Org },
      { id: "9999", label: "Mock Site", level: LocationLevel.Site },
      { id: "MOCKCAM01-a", label: "Mock Camera 01", level: LocationLevel.Sensor },
    ],
    sop: null,
    description: null,
    graph: null,
    imageUrl: "https://example.invalid/sceneiq/mock/cam01.jpg",
    imageWidth: 512,
    imageHeight: 512,
    editable: true,
    zones: [
      {
        id: "excl-0",
        zoneType: ZoneType.Exclude,
        category: ZoneCategory.Exclusion,
        label: "Fence exclusion 1",
        polygonNodes: [
          { x: 348, y: 115 },
          { x: 398, y: 198 },
          { x: 511, y: 249 },
          { x: 372, y: 109 },
        ],
      },
      {
        id: "alert-A",
        zoneType: ZoneType.Include,
        category: ZoneCategory.Alert,
        label: "A",
        polygonNodes: [
          { x: 80, y: 80 },
          { x: 240, y: 96 },
          { x: 224, y: 320 },
          { x: 96, y: 304 },
        ],
      },
    ],
    auditTrail: [
      {
        timestamp: "2026-06-24T07:34:57.353Z",
        actor: { name: "SceneIQ", email: null },
        action: "created",
        note: "Job card raised from scan (confidence: 1)",
      },
    ],
  },
  {
    id: "019ef48e-29da-70e2-9c0f-d07095aeda1a",
    siteId: "9999",
    sensorId: "MOCKCAM01-a",
    title: null,
    cardType: "exclusion_zones",
    status: JobCardStatus.Active,
    priority: null,
    createdAt: "2026-06-23T12:56:58.074Z",
    location: [
      { id: "9998", label: "Mock Org", level: LocationLevel.Org },
      { id: "9999", label: "Mock Site", level: LocationLevel.Site },
      { id: "MOCKCAM01-a", label: "Mock Camera 01", level: LocationLevel.Sensor },
    ],
    sop: null,
    description: null,
    graph: null,
    imageUrl: null,
    imageWidth: 512,
    imageHeight: 512,
    editable: true,
    zones: [
      {
        id: "excl-0",
        zoneType: ZoneType.Exclude,
        category: ZoneCategory.Exclusion,
        label: "Tree exclusion 1",
        polygonNodes: [
          { x: 0, y: 0 },
          { x: 11, y: 183 },
          { x: 104, y: 127 },
          { x: 196, y: 65 },
        ],
      },
    ],
    auditTrail: [
      {
        timestamp: "2026-06-23T12:56:58.074Z",
        actor: { name: "SceneIQ", email: null },
        action: "created",
        note: "Job card raised from scan (confidence: 0)",
      },
    ],
  },
];
