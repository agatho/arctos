-- =============================================================================
-- ARCTOS demo data seed 71 -- process lanes, RACI overrides, process
-- simulation parameters and incident playbooks
--
-- These tables are read by the product and written by no seed:
--
--   process_lane               lanes and pools with their carrier
--                              (processes/[id]/lanes, diagram overlay:
--                              trust boundary and lane layer)
--   process_raci_override      Consulted / Informed per activity
--                              (properties panel of the BPMN editor,
--                              bpm/my-processes)
--   simulation_scenario        simulation scenarios of a process
--   simulation_activity_param  duration and cost per activity
--                              (diagram overlay, layer "operations";
--                              GET processes/[id]/simulation/scenarios[/params])
--   playbook_activation        playbook of a security incident
--                              (isms/incidents/[id], tab "Playbook")
--
-- PARENTS CREATED HERE, because the demo tenant has none that fit:
--
--   * One process with a collaboration diagram (process, process_version,
--     process_step). None of the nine demo processes has a lane or a pool in
--     its BPMN XML, and a process_lane row whose element is not in the current
--     diagram is shown as "no longer in the diagram". The new process has one
--     pool with three lanes and one black-box pool for a service provider.
--     process_lane and process_step.lane_step_id are exactly what
--     syncProcessLanes() derives from that XML (element id, name, kind,
--     document order, membership by flowNodeRef); the carriers (role,
--     organisational unit, vendor, is_external) are what the maintenance form
--     PATCH processes/[id]/lanes/[laneId] adds.
--   * Two playbook templates with phases and task templates. A database
--     migrated from zero has no playbook_template (migration 0028 seeds them
--     for "the first organization" and finds none), which is why seed 64 left
--     playbook_activation out.
--   * The tasks and timeline entries of the two activations (task,
--     incident_timeline_entry), as activatePlaybook() and the abort route
--     write them. The engine writes English timeline texts; the rows here
--     carry the German wording.
--
-- Parents resolved, not created: custom_role, eam_org_unit and vendor by name;
-- the process of the RACI overrides by name; the two security incidents, the
-- due diligence session and its questions by the fixed ids of seeds 02, 64
-- and 26.
--
-- RACI overrides follow the properties panel, which is the only writer the
-- product has: participant_bpmn_id holds the id of a custom_role and the
-- letter is C or I (apps/web/src/components/bpmn/arctos-properties-panel.tsx).
-- They hang off the latest version of an existing process.
--
-- Simulation parameters are input data, not results: no
-- process_simulation_result row is seeded, a run draws random numbers. The
-- duration is in minutes (the overlay reads it as durationMinutes), the cost
-- of an activity is its most likely duration at the hourly rate of the
-- resource in resource_config. gateway_probabilities is the probability that
-- the activity is executed at all, which is how the run route reads it.
-- step_key stays NULL as the PUT route leaves it. The overlay shows the most
-- recently updated scenario of a process, which is the as-is scenario.
--
-- Nothing here makes a worker send anything:
--   * The playbook of the ransomware incident is "aborted";
--     playbook-phase-escalation only looks at active activations.
--   * The playbook of the DDoS incident is active in its last phase. That
--     phase has no escalation_role_on_overdue, and the worker notifies only
--     for a phase that names one. Its deadline is 30 days after activation,
--     the term of the NIS2 final report that seed 64 leaves as a draft.
--   * Both incidents have an activation after this seed, so
--     playbook-suggestion skips them.
--
-- NOT seeded:
--   dd_evidence                  a row without a stored object offers a
--                                download that answers 404 "not_stored".
--   document_file                the document page links every row to a
--                                download that reads the bytes from storage
--                                and compares their SHA-256; there are none.
--   framework_coverage_snapshot  written weekly by the worker from
--                                framework_gap_analysis, which is empty in the
--                                demo tenant.
--   architecture_rule_violation  written daily by eam-rule-evaluator; the
--                                tenant has no architecture_rule, and the
--                                evaluator resolves every open violation its
--                                own two hard-wired checks do not confirm.
--   eam_object_suggestion        recomputed daily by eam-suggestion-compute,
--                                which also deletes rows older than 7 days.
--
-- Depends on: seed_demo_00_platform (org, personas, custom roles),
--             seed_demo_02 and seed_demo_64 (security incidents),
--             seed_demo_14 (processes), seed_demo_26 (due diligence),
--             seed_demo_63 (organisational units), vendor demo data.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', true);

-- ── Process with lanes ──────────────────────────────────────────────────────
-- Support process, shown on the process map after the three existing ones.
INSERT INTO process
  (id, org_id, name, description, level, notation, status, process_owner_id,
   department, current_version, is_essential, published_at, map_category,
   map_sequence, created_by, updated_by, created_at, updated_at)
VALUES (
  '71000000-0000-4000-8000-000000000001',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  'Berechtigungsvergabe für Geschäftsanwendungen',
  'Beantragung, Prüfung und Einrichtung von Zugriffsrechten auf Geschäftsanwendungen: fachliche Freigabe durch die Führungskraft, Prüfung auf Funktionstrennungskonflikte durch die Informationssicherheit, Einrichtung durch den IT-Betrieb. Die Konten der gehosteten Anwendungen legt der Plattformbetreiber im Auftrag an.',
  1, 'bpmn', 'published',
  '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'IT-Betrieb', 1, false,
  now() - interval '45 days',
  'support', 40,
  '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
  now() - interval '52 days', now() - interval '45 days'
) ON CONFLICT (id) DO NOTHING;

-- The collaboration comes first in the document, so the two pools take the
-- sequence numbers 0 and 1 and the lanes 2 to 4.
INSERT INTO process_version
  (id, process_id, org_id, version_number, bpmn_xml, change_summary, is_current,
   created_by, created_at)
VALUES (
  '71000000-0000-4000-8000-000000000002',
  '71000000-0000-4000-8000-000000000001',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  1,
  $bpmn$<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Def_7101" targetNamespace="http://arctos.dev/bpmn">
  <bpmn:collaboration id="Collab_7101">
    <bpmn:participant id="Participant_BV_Meridian" name="Meridian-Gruppe" processRef="Process_7101"/>
    <bpmn:participant id="Participant_BV_CloudNova" name="CloudNova GmbH (Plattformbetrieb)"/>
    <bpmn:messageFlow id="MsgFlow_BV_1" name="Auftrag Kontoanlage" sourceRef="Task_BV_Einrichten" targetRef="Participant_BV_CloudNova"/>
    <bpmn:messageFlow id="MsgFlow_BV_2" name="Bestätigung" sourceRef="Participant_BV_CloudNova" targetRef="Task_BV_Einrichten"/>
  </bpmn:collaboration>
  <bpmn:process id="Process_7101" isExecutable="false">
    <bpmn:laneSet id="LaneSet_7101">
      <bpmn:lane id="Lane_BV_Fachbereich" name="Fachbereich">
        <bpmn:flowNodeRef>Start_BV</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_BV_Antrag</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_BV_Freigabe</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_BV_InfoSec" name="Informationssicherheit">
        <bpmn:flowNodeRef>Task_BV_SoD</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Gateway_BV_Konflikt</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_BV_Ablehnen</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_BV_Abgelehnt</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_BV_ITBetrieb" name="IT-Betrieb">
        <bpmn:flowNodeRef>Task_BV_Einrichten</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_BV_Doku</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_BV_Vergeben</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_BV" name="Berechtigung benötigt"><bpmn:outgoing>Flow_BV_1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Task_BV_Antrag" name="Berechtigung beantragen"><bpmn:incoming>Flow_BV_1</bpmn:incoming><bpmn:outgoing>Flow_BV_2</bpmn:outgoing></bpmn:task>
    <bpmn:task id="Task_BV_Freigabe" name="Antrag fachlich freigeben"><bpmn:incoming>Flow_BV_2</bpmn:incoming><bpmn:outgoing>Flow_BV_3</bpmn:outgoing></bpmn:task>
    <bpmn:task id="Task_BV_SoD" name="Funktionstrennung prüfen"><bpmn:incoming>Flow_BV_3</bpmn:incoming><bpmn:outgoing>Flow_BV_4</bpmn:outgoing></bpmn:task>
    <bpmn:exclusiveGateway id="Gateway_BV_Konflikt" name="Konflikt festgestellt?"><bpmn:incoming>Flow_BV_4</bpmn:incoming><bpmn:outgoing>Flow_BV_5</bpmn:outgoing><bpmn:outgoing>Flow_BV_7</bpmn:outgoing></bpmn:exclusiveGateway>
    <bpmn:task id="Task_BV_Ablehnen" name="Antrag ablehnen und begründen"><bpmn:incoming>Flow_BV_5</bpmn:incoming><bpmn:outgoing>Flow_BV_6</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="End_BV_Abgelehnt" name="Antrag abgelehnt"><bpmn:incoming>Flow_BV_6</bpmn:incoming></bpmn:endEvent>
    <bpmn:task id="Task_BV_Einrichten" name="Berechtigung einrichten"><bpmn:incoming>Flow_BV_7</bpmn:incoming><bpmn:outgoing>Flow_BV_8</bpmn:outgoing></bpmn:task>
    <bpmn:task id="Task_BV_Doku" name="Vergabe dokumentieren"><bpmn:incoming>Flow_BV_8</bpmn:incoming><bpmn:outgoing>Flow_BV_9</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="End_BV_Vergeben" name="Berechtigung vergeben"><bpmn:incoming>Flow_BV_9</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_BV_1" sourceRef="Start_BV" targetRef="Task_BV_Antrag"/>
    <bpmn:sequenceFlow id="Flow_BV_2" sourceRef="Task_BV_Antrag" targetRef="Task_BV_Freigabe"/>
    <bpmn:sequenceFlow id="Flow_BV_3" sourceRef="Task_BV_Freigabe" targetRef="Task_BV_SoD"/>
    <bpmn:sequenceFlow id="Flow_BV_4" sourceRef="Task_BV_SoD" targetRef="Gateway_BV_Konflikt"/>
    <bpmn:sequenceFlow id="Flow_BV_5" name="ja" sourceRef="Gateway_BV_Konflikt" targetRef="Task_BV_Ablehnen"/>
    <bpmn:sequenceFlow id="Flow_BV_6" sourceRef="Task_BV_Ablehnen" targetRef="End_BV_Abgelehnt"/>
    <bpmn:sequenceFlow id="Flow_BV_7" name="nein" sourceRef="Gateway_BV_Konflikt" targetRef="Task_BV_Einrichten"/>
    <bpmn:sequenceFlow id="Flow_BV_8" sourceRef="Task_BV_Einrichten" targetRef="Task_BV_Doku"/>
    <bpmn:sequenceFlow id="Flow_BV_9" sourceRef="Task_BV_Doku" targetRef="End_BV_Vergeben"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diag_7101">
    <bpmndi:BPMNPlane id="Plane_7101" bpmnElement="Collab_7101">
      <bpmndi:BPMNShape id="Participant_BV_Meridian_di" bpmnElement="Participant_BV_Meridian" isHorizontal="true"><dc:Bounds x="120" y="60" width="960" height="450"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_BV_Fachbereich_di" bpmnElement="Lane_BV_Fachbereich" isHorizontal="true"><dc:Bounds x="150" y="60" width="930" height="150"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_BV_InfoSec_di" bpmnElement="Lane_BV_InfoSec" isHorizontal="true"><dc:Bounds x="150" y="210" width="930" height="150"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_BV_ITBetrieb_di" bpmnElement="Lane_BV_ITBetrieb" isHorizontal="true"><dc:Bounds x="150" y="360" width="930" height="150"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Participant_BV_CloudNova_di" bpmnElement="Participant_BV_CloudNova" isHorizontal="true"><dc:Bounds x="120" y="570" width="960" height="80"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Start_BV_di" bpmnElement="Start_BV"><dc:Bounds x="202" y="117" width="36" height="36"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_BV_Antrag_di" bpmnElement="Task_BV_Antrag"><dc:Bounds x="290" y="95" width="100" height="80"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_BV_Freigabe_di" bpmnElement="Task_BV_Freigabe"><dc:Bounds x="450" y="95" width="100" height="80"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_BV_SoD_di" bpmnElement="Task_BV_SoD"><dc:Bounds x="450" y="245" width="100" height="80"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Gateway_BV_Konflikt_di" bpmnElement="Gateway_BV_Konflikt" isMarkerVisible="true"><dc:Bounds x="625" y="260" width="50" height="50"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_BV_Ablehnen_di" bpmnElement="Task_BV_Ablehnen"><dc:Bounds x="750" y="245" width="100" height="80"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_BV_Abgelehnt_di" bpmnElement="End_BV_Abgelehnt"><dc:Bounds x="922" y="267" width="36" height="36"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_BV_Einrichten_di" bpmnElement="Task_BV_Einrichten"><dc:Bounds x="600" y="395" width="100" height="80"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_BV_Doku_di" bpmnElement="Task_BV_Doku"><dc:Bounds x="770" y="395" width="100" height="80"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_BV_Vergeben_di" bpmnElement="End_BV_Vergeben"><dc:Bounds x="942" y="417" width="36" height="36"/></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_BV_1_di" bpmnElement="Flow_BV_1"><di:waypoint x="238" y="135"/><di:waypoint x="290" y="135"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_BV_2_di" bpmnElement="Flow_BV_2"><di:waypoint x="390" y="135"/><di:waypoint x="450" y="135"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_BV_3_di" bpmnElement="Flow_BV_3"><di:waypoint x="500" y="175"/><di:waypoint x="500" y="245"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_BV_4_di" bpmnElement="Flow_BV_4"><di:waypoint x="550" y="285"/><di:waypoint x="625" y="285"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_BV_5_di" bpmnElement="Flow_BV_5"><di:waypoint x="675" y="285"/><di:waypoint x="750" y="285"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_BV_6_di" bpmnElement="Flow_BV_6"><di:waypoint x="850" y="285"/><di:waypoint x="922" y="285"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_BV_7_di" bpmnElement="Flow_BV_7"><di:waypoint x="650" y="310"/><di:waypoint x="650" y="395"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_BV_8_di" bpmnElement="Flow_BV_8"><di:waypoint x="700" y="435"/><di:waypoint x="770" y="435"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_BV_9_di" bpmnElement="Flow_BV_9"><di:waypoint x="870" y="435"/><di:waypoint x="942" y="435"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="MsgFlow_BV_1_di" bpmnElement="MsgFlow_BV_1"><di:waypoint x="630" y="475"/><di:waypoint x="630" y="570"/></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="MsgFlow_BV_2_di" bpmnElement="MsgFlow_BV_2"><di:waypoint x="670" y="570"/><di:waypoint x="670" y="475"/></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>$bpmn$,
  'Erste freigegebene Fassung mit Zuständigkeiten je Bahn und dem Plattformbetreiber als externem Beteiligten.',
  true,
  '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
  now() - interval '45 days'
) ON CONFLICT (id) DO NOTHING;

-- ── Lanes and pools ─────────────────────────────────────────────────────────
-- Element id, name, kind and order are those of the XML above. The pool of
-- the own organisation carries nothing; the provider pool is external and
-- tied to the vendor record (processing inside the EU, hence no third
-- country). Lanes carry the owning role and, where one exists, the
-- organisational unit.
INSERT INTO process_lane
  (id, org_id, process_id, bpmn_element_id, step_key, name, kind, parent_lane_id,
   org_unit_id, custom_role_id, vendor_id, is_external, third_country,
   sequence_order, created_at, updated_at, created_by, updated_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       '71000000-0000-4000-8000-000000000001', v.bpmn_element_id, v.step_key::uuid,
       v.name, v.kind, NULL,
       (SELECT ou.id FROM eam_org_unit ou
         WHERE ou.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND ou.name = v.org_unit),
       (SELECT cr.id FROM custom_role cr
         WHERE cr.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND cr.name = v.role),
       (SELECT vd.id FROM vendor vd
         WHERE vd.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND vd.name = v.vendor
           AND vd.deleted_at IS NULL),
       v.is_external, NULL, v.sequence_order,
       now() - interval '45 days', now() - interval '44 days',
       'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768'
FROM (VALUES
  ('71000000-0000-4000-8000-000000000021', 'Participant_BV_Meridian',
   '71000000-0000-4000-8000-0000000000a1', 'Meridian-Gruppe', 'pool',
   NULL, NULL, NULL, false, 0),
  ('71000000-0000-4000-8000-000000000022', 'Participant_BV_CloudNova',
   '71000000-0000-4000-8000-0000000000a2', 'CloudNova GmbH (Plattformbetrieb)', 'pool',
   NULL, NULL, 'CloudNova GmbH', true, 1),
  ('71000000-0000-4000-8000-000000000023', 'Lane_BV_Fachbereich',
   '71000000-0000-4000-8000-0000000000a3', 'Fachbereich', 'lane',
   NULL, 'Fachbereichsleiter', NULL, false, 2),
  ('71000000-0000-4000-8000-000000000024', 'Lane_BV_InfoSec',
   '71000000-0000-4000-8000-0000000000a4', 'Informationssicherheit', 'lane',
   'Informationssicherheit', 'CISO / ISB', NULL, false, 3),
  ('71000000-0000-4000-8000-000000000025', 'Lane_BV_ITBetrieb',
   '71000000-0000-4000-8000-0000000000a5', 'IT-Betrieb', 'lane',
   'IT-Betrieb', 'IT-Sicherheitsanalyst', NULL, false, 4)
) AS v(id, bpmn_element_id, step_key, name, kind, org_unit, role, vendor,
       is_external, sequence_order)
ON CONFLICT DO NOTHING;

-- ── Steps of the process ────────────────────────────────────────────────────
-- Tasks and the gateway, each assigned to the lane that lists it as a
-- flowNodeRef. Events are not kept as steps, as in the other demo processes.
INSERT INTO process_step
  (id, process_id, org_id, bpmn_element_id, name, description, step_type,
   responsible_role, sequence_order, lane_step_id, created_at, updated_at)
SELECT v.id::uuid, '71000000-0000-4000-8000-000000000001',
       'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.bpmn_element_id, v.name,
       v.description, v.step_type::step_type, v.responsible_role, v.sequence_order,
       v.lane_id::uuid, now() - interval '45 days', now() - interval '45 days'
FROM (VALUES
  ('71000000-0000-4000-8000-000000000011', 'Task_BV_Antrag', 'Berechtigung beantragen',
   'Die antragstellende Person wählt Anwendung und Rolle aus dem Berechtigungskatalog und begründet den Bedarf.',
   'task', 'Fachbereich', 1, '71000000-0000-4000-8000-000000000023'),
  ('71000000-0000-4000-8000-000000000012', 'Task_BV_Freigabe', 'Antrag fachlich freigeben',
   'Die Führungskraft bestätigt, dass die Rolle für die Aufgabe erforderlich ist (Need-to-know).',
   'task', 'Fachbereichsleitung', 2, '71000000-0000-4000-8000-000000000023'),
  ('71000000-0000-4000-8000-000000000013', 'Task_BV_SoD', 'Funktionstrennung prüfen',
   'Abgleich der beantragten Rolle mit den bestehenden Rollen der Person gegen die Regeln zur Funktionstrennung.',
   'task', 'Informationssicherheit', 3, '71000000-0000-4000-8000-000000000024'),
  ('71000000-0000-4000-8000-000000000014', 'Gateway_BV_Konflikt', 'Konflikt festgestellt?',
   'Entscheidung, ob die beantragte Rolle mit einer vorhandenen Rolle unvereinbar ist.',
   'gateway', 'Informationssicherheit', 4, '71000000-0000-4000-8000-000000000024'),
  ('71000000-0000-4000-8000-000000000015', 'Task_BV_Ablehnen', 'Antrag ablehnen und begründen',
   'Ablehnung mit Verweis auf die verletzte Regel und Hinweis auf eine zulässige Alternative.',
   'task', 'Informationssicherheit', 5, '71000000-0000-4000-8000-000000000024'),
  ('71000000-0000-4000-8000-000000000016', 'Task_BV_Einrichten', 'Berechtigung einrichten',
   'Rolle im Zielsystem zuweisen. Für gehostete Anwendungen wird die Kontoanlage beim Plattformbetreiber beauftragt und dessen Bestätigung abgewartet.',
   'task', 'IT-Betrieb', 6, '71000000-0000-4000-8000-000000000025'),
  ('71000000-0000-4000-8000-000000000017', 'Task_BV_Doku', 'Vergabe dokumentieren',
   'Vergabe mit Antrag, Freigabe und Prüfergebnis im Berechtigungsregister festhalten.',
   'task', 'IT-Betrieb', 7, '71000000-0000-4000-8000-000000000025')
) AS v(id, bpmn_element_id, name, description, step_type, responsible_role,
       sequence_order, lane_id)
ON CONFLICT DO NOTHING;

-- ── RACI overrides ──────────────────────────────────────────────────────────
-- Consulted and Informed roles on the three steps of the order processing
-- process, on its latest version. The participant is a custom role, resolved
-- by name; the row is unique per version, activity and participant.
INSERT INTO process_raci_override
  (id, process_version_id, org_id, activity_bpmn_id, participant_bpmn_id,
   raci_role, overridden_by, created_at)
SELECT v.id::uuid, pv.id, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.activity,
       cr.id::text, v.raci_role, 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768',
       now() - make_interval(days => v.days_ago)
FROM (VALUES
  ('71000000-0000-4000-8000-000000000101', 'Task_OA_Annahme', 'Vertragsmanager', 'C', 21),
  ('71000000-0000-4000-8000-000000000102', 'Task_OA_Annahme', 'Qualitaetsmanager', 'I', 21),
  ('71000000-0000-4000-8000-000000000103', 'CallActivity_OA_Touren', 'Fachbereichsleiter', 'I', 20),
  ('71000000-0000-4000-8000-000000000104', 'Task_OA_Auslieferung', 'Qualitaetsmanager', 'C', 20),
  ('71000000-0000-4000-8000-000000000105', 'Task_OA_Auslieferung', 'Risikomanager', 'I', 9)
) AS v(id, activity, role, raci_role, days_ago)
JOIN custom_role cr
  ON cr.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND cr.name = v.role
JOIN LATERAL (
  SELECT pv2.id
  FROM process_version pv2
  JOIN process p ON p.id = pv2.process_id
  WHERE p.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
    AND p.name = 'Auftragsabwicklung Logistik'
    AND p.deleted_at IS NULL
  ORDER BY pv2.version_number DESC
  LIMIT 1
) pv ON true
ON CONFLICT DO NOTHING;

-- ── Simulation scenarios ────────────────────────────────────────────────────
-- 480 requests in 365 days. Hourly rates: department 54, information
-- security 72, IT operations 66. The as-is scenario is the more recently
-- updated one and therefore the one the diagram overlay shows.
INSERT INTO simulation_scenario
  (id, org_id, process_id, name, description, case_count, time_period_days,
   resource_config, status, created_by, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       '71000000-0000-4000-8000-000000000001', v.name, v.description, 480, 365,
       '[{"id": "fachbereich", "name": "Fachbereich", "capacity": 12, "costPerHour": 54},
         {"id": "infosec", "name": "Informationssicherheit", "capacity": 2, "costPerHour": 72},
         {"id": "it_betrieb", "name": "IT-Betrieb", "capacity": 3, "costPerHour": 66}]'::jsonb,
       'draft', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768',
       now() - make_interval(days => v.created_days_ago),
       now() - make_interval(days => v.updated_days_ago)
FROM (VALUES
  ('71000000-0000-4000-8000-000000000201', 'Ist-Zustand: manuelle Prüfung der Funktionstrennung',
   'Ablauf wie heute gelebt. Die Informationssicherheit gleicht jede beantragte Rolle von Hand mit dem Berechtigungsregister ab; rund jeder achte Antrag wird wegen eines Konflikts abgelehnt. Mengengerüst: 480 Anträge im Jahr.',
   16, 3),
  ('71000000-0000-4000-8000-000000000202', 'Soll: regelbasierte Vorprüfung der Funktionstrennung',
   'Die Regeln zur Funktionstrennung werden beim Antrag automatisch ausgewertet. Die Informationssicherheit prüft nur noch das Ergebnis, die Einrichtung erfolgt über vorbereitete Rollenpakete. Mengengerüst und Ablehnungsquote unverändert.',
   14, 10)
) AS v(id, name, description, created_days_ago, updated_days_ago)
ON CONFLICT (id) DO NOTHING;

-- Durations in minutes (minimum, most likely, maximum). Cost per execution =
-- most likely duration x hourly rate / 60. An activity behind the gateway
-- carries the probability of its branch: 12 percent of the requests are
-- rejected, 88 percent are set up.
INSERT INTO simulation_activity_param
  (id, scenario_id, org_id, activity_id, activity_name, duration_min,
   duration_most_likely, duration_max, cost_per_execution, resource_id,
   gateway_probabilities, created_at)
SELECT v.id::uuid, v.scenario_id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       v.activity_id, v.activity_name, v.d_min, v.d_ml, v.d_max, v.cost,
       v.resource_id, v.gateway::jsonb, s.updated_at
FROM (VALUES
  ('71000000-0000-4000-8000-000000000211', '71000000-0000-4000-8000-000000000201',
   'Task_BV_Antrag', 'Berechtigung beantragen', 5, 10, 20, 9.00, 'fachbereich', NULL),
  ('71000000-0000-4000-8000-000000000212', '71000000-0000-4000-8000-000000000201',
   'Task_BV_Freigabe', 'Antrag fachlich freigeben', 5, 15, 60, 13.50, 'fachbereich', NULL),
  ('71000000-0000-4000-8000-000000000213', '71000000-0000-4000-8000-000000000201',
   'Task_BV_SoD', 'Funktionstrennung prüfen', 10, 25, 90, 30.00, 'infosec', NULL),
  ('71000000-0000-4000-8000-000000000214', '71000000-0000-4000-8000-000000000201',
   'Task_BV_Ablehnen', 'Antrag ablehnen und begründen', 5, 10, 30, 12.00, 'infosec',
   '{"Flow_BV_5": 0.12}'),
  ('71000000-0000-4000-8000-000000000215', '71000000-0000-4000-8000-000000000201',
   'Task_BV_Einrichten', 'Berechtigung einrichten', 10, 20, 45, 22.00, 'it_betrieb',
   '{"Flow_BV_7": 0.88}'),
  ('71000000-0000-4000-8000-000000000216', '71000000-0000-4000-8000-000000000201',
   'Task_BV_Doku', 'Vergabe dokumentieren', 3, 5, 15, 5.50, 'it_betrieb',
   '{"Flow_BV_7": 0.88}'),
  ('71000000-0000-4000-8000-000000000221', '71000000-0000-4000-8000-000000000202',
   'Task_BV_Antrag', 'Berechtigung beantragen', 5, 10, 20, 9.00, 'fachbereich', NULL),
  ('71000000-0000-4000-8000-000000000222', '71000000-0000-4000-8000-000000000202',
   'Task_BV_Freigabe', 'Antrag fachlich freigeben', 5, 15, 60, 13.50, 'fachbereich', NULL),
  ('71000000-0000-4000-8000-000000000223', '71000000-0000-4000-8000-000000000202',
   'Task_BV_SoD', 'Funktionstrennung prüfen', 2, 5, 20, 6.00, 'infosec', NULL),
  ('71000000-0000-4000-8000-000000000224', '71000000-0000-4000-8000-000000000202',
   'Task_BV_Ablehnen', 'Antrag ablehnen und begründen', 5, 10, 30, 12.00, 'infosec',
   '{"Flow_BV_5": 0.12}'),
  ('71000000-0000-4000-8000-000000000225', '71000000-0000-4000-8000-000000000202',
   'Task_BV_Einrichten', 'Berechtigung einrichten', 5, 10, 30, 11.00, 'it_betrieb',
   '{"Flow_BV_7": 0.88}'),
  ('71000000-0000-4000-8000-000000000226', '71000000-0000-4000-8000-000000000202',
   'Task_BV_Doku', 'Vergabe dokumentieren', 3, 5, 15, 5.50, 'it_betrieb',
   '{"Flow_BV_7": 0.88}')
) AS v(id, scenario_id, activity_id, activity_name, d_min, d_ml, d_max, cost,
       resource_id, gateway)
JOIN simulation_scenario s ON s.id = v.scenario_id::uuid
ON CONFLICT DO NOTHING;

-- ── Playbook templates ──────────────────────────────────────────────────────
-- Shaped as POST /playbooks writes them. Roles are the vocabulary of the
-- playbook engine (ciso, it_lead, communications).
INSERT INTO playbook_template
  (id, org_id, name, description, trigger_category, trigger_min_severity,
   is_active, estimated_duration_hours, created_at, updated_at, created_by)
VALUES
  ('71000000-0000-4000-8000-000000000301', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Reaktionsplan Ransomware',
   'Vorgehen bei Verschlüsselungstrojanern: befallene Systeme isolieren, Beweise sichern, Einfallstor schließen, aus geprüften Sicherungen wiederherstellen und den Vorfall nachbereiten.',
   'ransomware', 'significant', true, 336,
   '2026-01-20 10:00:00+01', '2026-01-20 10:00:00+01',
   'f22a4bc0-0147-4c0d-a02f-98cf65f1e768'),
  ('71000000-0000-4000-8000-000000000302', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Reaktionsplan DDoS-Angriff',
   'Vorgehen bei Überlastangriffen auf öffentlich erreichbare Dienste: Angriff bestätigen und abwehren, Betrieb stabilisieren, Meldefristen nach NIS2 einhalten und den Schutz dauerhaft nachziehen.',
   'ddos', 'significant', true, 720,
   '2026-01-20 10:30:00+01', '2026-01-20 10:30:00+01',
   'f22a4bc0-0147-4c0d-a02f-98cf65f1e768')
ON CONFLICT (id) DO NOTHING;

-- The last phase of each plan is follow-up work and names no escalation role.
INSERT INTO playbook_phase
  (id, template_id, name, description, sort_order, deadline_hours_relative,
   escalation_role_on_overdue, communication_template_key)
VALUES
  ('71000000-0000-4000-8000-000000000311', '71000000-0000-4000-8000-000000000301',
   'Eindämmung', 'Ausbreitung stoppen und Beweise sichern.', 1, 4, 'ciso', 'playbook_phase_start'),
  ('71000000-0000-4000-8000-000000000312', '71000000-0000-4000-8000-000000000301',
   'Beseitigung', 'Einfallstor schließen und Schadsoftware entfernen.', 2, 48, 'ciso', 'playbook_phase_start'),
  ('71000000-0000-4000-8000-000000000313', '71000000-0000-4000-8000-000000000301',
   'Wiederherstellung', 'Systeme und Daten aus geprüften Sicherungen zurückholen.', 3, 120, 'ciso', 'playbook_phase_start'),
  ('71000000-0000-4000-8000-000000000314', '71000000-0000-4000-8000-000000000301',
   'Nachbereitung', 'Ursachen auswerten und Maßnahmen ableiten.', 4, 336, NULL, NULL),
  ('71000000-0000-4000-8000-000000000321', '71000000-0000-4000-8000-000000000302',
   'Erkennung und Abwehr', 'Angriff bestätigen und Abwehrmaßnahmen einschalten.', 1, 4, 'ciso', 'playbook_phase_start'),
  ('71000000-0000-4000-8000-000000000322', '71000000-0000-4000-8000-000000000302',
   'Stabilisierung und Meldungen', 'Betrieb absichern und die Meldefristen einhalten.', 2, 72, 'ciso', 'playbook_phase_start'),
  ('71000000-0000-4000-8000-000000000323', '71000000-0000-4000-8000-000000000302',
   'Wiederherstellung und Nachbereitung', 'Normalbetrieb bestätigen, Abschlussbericht und Lehren aus dem Vorfall.', 3, 720, NULL, NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO playbook_task_template
  (id, phase_id, title, description, assigned_role, deadline_hours_relative,
   is_critical_path, sort_order, checklist_items)
SELECT v.id::uuid, v.phase_id::uuid, v.title, v.description, v.assigned_role,
       v.deadline_hours, v.is_critical, v.sort_order, v.checklist::jsonb
FROM (VALUES
  ('71000000-0000-4000-8000-000000000331', '71000000-0000-4000-8000-000000000311',
   'Betroffene Systeme vom Netz trennen',
   'Befallene Systeme sofort isolieren, aber nicht ausschalten, damit der Arbeitsspeicher für die Forensik erhalten bleibt.',
   'it_lead', 1, true, 1,
   '["Netzwerkverbindungen trennen", "Segment an der Firewall sperren", "Isolierte Systeme dokumentieren"]'),
  ('71000000-0000-4000-8000-000000000332', '71000000-0000-4000-8000-000000000311',
   'Krisenstab und Incident-Response-Team aktivieren',
   'Mitglieder alarmieren, Kommunikationskanal außerhalb der betroffenen Infrastruktur eröffnen.',
   'ciso', 1, true, 2,
   '["Alarmierung auslösen", "Ersatzkanal eröffnen", "Erreichbarkeit bestätigen"]'),
  ('71000000-0000-4000-8000-000000000333', '71000000-0000-4000-8000-000000000311',
   'Forensische Beweise sichern',
   'Speicherabbilder und Protokolle sichern, bevor bereinigt wird.',
   'it_lead', 3, true, 3,
   '["Speicherabbild erstellen", "Protokolle sichern", "Beweiskette dokumentieren"]'),
  ('71000000-0000-4000-8000-000000000334', '71000000-0000-4000-8000-000000000312',
   'Einfallstor ermitteln',
   'Feststellen, auf welchem Weg die Schadsoftware in das Netz gelangt ist.',
   'it_lead', 12, true, 1,
   '["E-Mail-Protokolle auswerten", "Fernzugänge prüfen", "Erstbefall eingrenzen"]'),
  ('71000000-0000-4000-8000-000000000335', '71000000-0000-4000-8000-000000000312',
   'Kompromittierte Zugangsdaten zurücksetzen',
   'Kennwörter aller möglicherweise betroffenen Konten zurücksetzen, privilegierte Konten zuerst.',
   'it_lead', 12, true, 2,
   '["Administrationskonten", "Dienstkonten", "Fernzugänge"]'),
  ('71000000-0000-4000-8000-000000000336', '71000000-0000-4000-8000-000000000312',
   'Schadsoftware entfernen und Systeme neu aufsetzen',
   'Befallene Systeme bereinigen oder neu installieren und den sauberen Zustand nachweisen.',
   'it_lead', 48, true, 3,
   '["Systeme neu aufsetzen", "Sauberen Zustand prüfen"]'),
  ('71000000-0000-4000-8000-000000000337', '71000000-0000-4000-8000-000000000313',
   'Systeme aus geprüften Sicherungen wiederherstellen',
   'Sicherungen vor dem Einspielen auf Befall prüfen, Wiederanlauf nach Priorität der Geschäftsprozesse.',
   'it_lead', 96, true, 1,
   '["Sicherung prüfen", "Wiederanlaufreihenfolge festlegen", "Funktionstest"]'),
  ('71000000-0000-4000-8000-000000000338', '71000000-0000-4000-8000-000000000313',
   'Fachbereiche über den Wiederanlauf informieren',
   'Stand und verbleibende Einschränkungen an die betroffenen Bereiche melden.',
   'communications', 120, false, 2, '[]'),
  ('71000000-0000-4000-8000-000000000339', '71000000-0000-4000-8000-000000000314',
   'Lessons-Learned-Workshop durchführen',
   'Ablauf, Entscheidungen und Schwachstellen mit allen Beteiligten auswerten.',
   'ciso', 240, false, 1, '[]'),
  ('71000000-0000-4000-8000-00000000033a', '71000000-0000-4000-8000-000000000314',
   'Abschlussbericht für die Geschäftsführung erstellen',
   'Ursache, Auswirkung, Kosten und beschlossene Maßnahmen zusammenfassen.',
   'ciso', 336, false, 2, '[]'),
  ('71000000-0000-4000-8000-000000000341', '71000000-0000-4000-8000-000000000321',
   'Angriffsmuster analysieren und Angriff bestätigen',
   'Verkehrsdaten auswerten, Störung von einem Angriff abgrenzen, Angriffsart bestimmen.',
   'it_lead', 1, true, 1,
   '["Verkehrsdaten auswerten", "Angriffsart bestimmen", "Betroffene Dienste benennen"]'),
  ('71000000-0000-4000-8000-000000000342', '71000000-0000-4000-8000-000000000321',
   'Scrubbing beim Provider aktivieren und Ratenbegrenzung einschalten',
   'Verkehr über den Filterdienst des Providers leiten und am Perimeter begrenzen.',
   'it_lead', 2, true, 2,
   '["Filterdienst anfordern", "Ratenbegrenzung setzen", "Wirkung prüfen"]'),
  ('71000000-0000-4000-8000-000000000343', '71000000-0000-4000-8000-000000000321',
   'Lage an Geschäftsführung und Krisenstab melden',
   'Erste Lagemeldung mit betroffenen Diensten und erwarteter Dauer.',
   'ciso', 2, false, 3, '[]'),
  ('71000000-0000-4000-8000-000000000344', '71000000-0000-4000-8000-000000000322',
   'Frühwarnung an das BSI abgeben (24 Stunden)',
   'Frühwarnung für einen erheblichen Sicherheitsvorfall innerhalb von 24 Stunden nach Kenntnis.',
   'ciso', 24, true, 1,
   '["Erheblichkeit bewerten", "Frühwarnung abgeben", "Eingang dokumentieren"]'),
  ('71000000-0000-4000-8000-000000000345', '71000000-0000-4000-8000-000000000322',
   'Betroffene Kunden informieren',
   'Kunden mit gestörten Schnittstellen über Störung, Ausweichwege und erwartete Dauer unterrichten.',
   'communications', 24, false, 2, '[]'),
  ('71000000-0000-4000-8000-000000000346', '71000000-0000-4000-8000-000000000322',
   'Meldung des Sicherheitsvorfalls abgeben (72 Stunden)',
   'Meldung mit erster Bewertung von Schwere und Auswirkung innerhalb von 72 Stunden.',
   'ciso', 72, true, 3,
   '["Erstbewertung erstellen", "Meldung abgeben", "Eingang dokumentieren"]'),
  ('71000000-0000-4000-8000-000000000347', '71000000-0000-4000-8000-000000000323',
   'Normalbetrieb bestätigen und Schutz dauerhaft einrichten',
   'Übergangsfilter aufheben, DDoS-Schutz als Dauerbetrieb vereinbaren, Überwachung anpassen.',
   'it_lead', 120, true, 1,
   '["Übergangsfilter aufheben", "Dauerschutz vereinbaren", "Schwellenwerte anpassen"]'),
  ('71000000-0000-4000-8000-000000000348', '71000000-0000-4000-8000-000000000323',
   'Abschlussbericht an das BSI vorbereiten und abgeben (ein Monat)',
   'Abschlussbericht mit Ursache, Verlauf, Abhilfemaßnahmen und grenzüberschreitenden Auswirkungen.',
   'ciso', 720, true, 2,
   '["Ursache und Verlauf beschreiben", "Abhilfemaßnahmen aufführen", "Bericht abgeben"]'),
  ('71000000-0000-4000-8000-000000000349', '71000000-0000-4000-8000-000000000323',
   'Lehren aus dem Vorfall ziehen und Notfallhandbuch anpassen',
   'Auswertung mit Betrieb und Provider, Änderungen in Notfallhandbuch und Übungsplan übernehmen.',
   'ciso', 600, false, 3, '[]')
) AS v(id, phase_id, title, description, assigned_role, deadline_hours,
       is_critical, sort_order, checklist)
ON CONFLICT (id) DO NOTHING;

-- ── Playbook activations ────────────────────────────────────────────────────
-- One per incident (unique key). completed_tasks_count is the figure the
-- engine stored at the last phase change; the status route counts the tasks
-- itself.
--
-- Ransomware incident of March 2026: activated when the crisis team was
-- convened, aborted two days later in the second phase.
INSERT INTO playbook_activation
  (id, org_id, template_id, incident_id, activated_at, activated_by, status,
   current_phase_id, completed_at, total_tasks_count, completed_tasks_count)
SELECT '71000000-0000-4000-8000-000000000361', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       '71000000-0000-4000-8000-000000000301', i.id,
       '2026-03-10 07:20:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'aborted',
       '71000000-0000-4000-8000-000000000312', '2026-03-12 15:00:00+00', 10, 3
FROM security_incident i
WHERE i.id = 'd0000000-0000-0000-0000-000000000570'
  AND i.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- DDoS incident: activated 50 minutes after detection, now in the last phase.
-- All times hang off the detection time of the incident, which seed 64 sets
-- relative to the day of seeding.
INSERT INTO playbook_activation
  (id, org_id, template_id, incident_id, activated_at, activated_by, status,
   current_phase_id, completed_at, total_tasks_count, completed_tasks_count)
SELECT '71000000-0000-4000-8000-000000000362', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       '71000000-0000-4000-8000-000000000302', i.id,
       i.detected_at + interval '50 minutes', '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
       'active', '71000000-0000-4000-8000-000000000323', NULL, 9, 6
FROM security_incident i
WHERE i.id = '64000000-0000-4000-8000-000000000001'
  AND i.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- ── Tasks of the activations ────────────────────────────────────────────────
-- One task per task template, as activatePlaybook() generates them: title,
-- description and role from the template, due date = activation + relative
-- deadline, priority "critical" on the critical path, metadata with phase and
-- template. done_after is the time from activation to completion in minutes;
-- cancelled tasks were open when the playbook was aborted and carry the time
-- of the abort. Assignees are the personas who worked on the incident.
INSERT INTO task
  (id, org_id, title, description, status, priority, assignee_id, assignee_role,
   due_date, completed_at, completed_by, source_entity_type, source_entity_id,
   metadata, created_at, updated_at, created_by, updated_by)
SELECT v.id::uuid, a.org_id, tt.title, tt.description, v.status::task_status,
       (CASE WHEN tt.is_critical_path THEN 'critical' ELSE 'medium' END)::task_priority,
       v.assignee::uuid, tt.assigned_role,
       a.activated_at + make_interval(hours => tt.deadline_hours_relative),
       CASE WHEN v.status = 'done'
            THEN a.activated_at + make_interval(mins => v.done_after) END,
       CASE WHEN v.status = 'done' THEN v.assignee::uuid END,
       'playbook_activation', a.id,
       jsonb_build_object(
         'playbookActivationId', a.id,
         'phaseId', ph.id,
         'taskTemplateId', tt.id,
         'phaseName', ph.name,
         'isCriticalPath', tt.is_critical_path,
         'checklistItems', coalesce(tt.checklist_items, '[]'::jsonb)),
       a.activated_at,
       CASE v.status
         WHEN 'done' THEN a.activated_at + make_interval(mins => v.done_after)
         WHEN 'cancelled' THEN a.completed_at
         WHEN 'in_progress' THEN a.activated_at + make_interval(mins => v.done_after)
         ELSE a.activated_at
       END,
       a.activated_by,
       CASE WHEN v.status = 'open' THEN NULL ELSE v.assignee::uuid END
FROM (VALUES
  -- ransomware: phase 1 done, phase 2 partly done, the rest cancelled
  ('71000000-0000-4000-8000-000000000371', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-000000000331', 'done', 40, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('71000000-0000-4000-8000-000000000372', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-000000000332', 'done', 15, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('71000000-0000-4000-8000-000000000373', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-000000000333', 'done', 170, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('71000000-0000-4000-8000-000000000374', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-000000000334', 'done', 1570, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('71000000-0000-4000-8000-000000000375', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-000000000335', 'done', 1780, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('71000000-0000-4000-8000-000000000376', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-000000000336', 'cancelled', NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('71000000-0000-4000-8000-000000000377', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-000000000337', 'cancelled', NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('71000000-0000-4000-8000-000000000378', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-000000000338', 'cancelled', NULL, 'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('71000000-0000-4000-8000-000000000379', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-000000000339', 'cancelled', NULL, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('71000000-0000-4000-8000-00000000037a', '71000000-0000-4000-8000-000000000361',
   '71000000-0000-4000-8000-00000000033a', 'cancelled', NULL, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  -- DDoS: phases 1 and 2 done, phase 3 one done, one in progress, one open
  ('71000000-0000-4000-8000-000000000381', '71000000-0000-4000-8000-000000000362',
   '71000000-0000-4000-8000-000000000341', 'done', 20, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('71000000-0000-4000-8000-000000000382', '71000000-0000-4000-8000-000000000362',
   '71000000-0000-4000-8000-000000000342', 'done', 135, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('71000000-0000-4000-8000-000000000383', '71000000-0000-4000-8000-000000000362',
   '71000000-0000-4000-8000-000000000343', 'done', 40, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('71000000-0000-4000-8000-000000000384', '71000000-0000-4000-8000-000000000362',
   '71000000-0000-4000-8000-000000000344', 'done', 490, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('71000000-0000-4000-8000-000000000385', '71000000-0000-4000-8000-000000000362',
   '71000000-0000-4000-8000-000000000345', 'done', 520, 'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('71000000-0000-4000-8000-000000000386', '71000000-0000-4000-8000-000000000362',
   '71000000-0000-4000-8000-000000000346', 'done', 3550, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('71000000-0000-4000-8000-000000000387', '71000000-0000-4000-8000-000000000362',
   '71000000-0000-4000-8000-000000000347', 'done', 5710, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('71000000-0000-4000-8000-000000000388', '71000000-0000-4000-8000-000000000362',
   '71000000-0000-4000-8000-000000000348', 'in_progress', 8600, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('71000000-0000-4000-8000-000000000389', '71000000-0000-4000-8000-000000000362',
   '71000000-0000-4000-8000-000000000349', 'open', NULL, '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
) AS v(id, activation_id, task_template_id, status, done_after, assignee)
JOIN playbook_activation a ON a.id = v.activation_id::uuid
JOIN playbook_task_template tt ON tt.id = v.task_template_id::uuid
JOIN playbook_phase ph ON ph.id = tt.phase_id
ON CONFLICT (id) DO NOTHING;

-- ── Timeline entries of the playbooks ───────────────────────────────────────
-- Activation, phase changes and the abort, with the action types the engine
-- uses. after_minutes counts from the activation.
INSERT INTO incident_timeline_entry
  (id, incident_id, org_id, action_type, description, occurred_at, added_by, created_at)
SELECT v.id::uuid, a.incident_id, a.org_id, v.action_type, v.description,
       a.activated_at + make_interval(mins => v.after_minutes), a.activated_by,
       a.activated_at + make_interval(mins => v.after_minutes)
FROM (VALUES
  ('71000000-0000-4000-8000-000000000391', '71000000-0000-4000-8000-000000000361',
   'playbook_activated', 0,
   'Playbook „Reaktionsplan Ransomware“ aktiviert. 10 Aufgaben in 4 Phasen erzeugt.'),
  ('71000000-0000-4000-8000-000000000392', '71000000-0000-4000-8000-000000000361',
   'phase_advanced', 175,
   'Übergang in die Phase „Beseitigung“: Alle Aufgaben der Phase „Eindämmung“ sind erledigt.'),
  ('71000000-0000-4000-8000-000000000393', '71000000-0000-4000-8000-000000000361',
   'playbook_aborted', 3340,
   'Playbook abgebrochen. Bereinigung und Wiederherstellung laufen nach dem Einsatzplan des hinzugezogenen Incident-Response-Teams weiter; die fünf offenen Aufgaben wurden storniert.'),
  ('71000000-0000-4000-8000-000000000394', '71000000-0000-4000-8000-000000000362',
   'playbook_activated', 0,
   'Playbook „Reaktionsplan DDoS-Angriff“ aktiviert. 9 Aufgaben in 3 Phasen erzeugt.'),
  ('71000000-0000-4000-8000-000000000395', '71000000-0000-4000-8000-000000000362',
   'phase_advanced', 140,
   'Übergang in die Phase „Stabilisierung und Meldungen“: Alle Aufgaben der Phase „Erkennung und Abwehr“ sind erledigt.'),
  ('71000000-0000-4000-8000-000000000396', '71000000-0000-4000-8000-000000000362',
   'phase_advanced', 3560,
   'Übergang in die Phase „Wiederherstellung und Nachbereitung“: Alle Aufgaben der Phase „Stabilisierung und Meldungen“ sind erledigt.')
) AS v(id, activation_id, action_type, after_minutes, description)
JOIN playbook_activation a ON a.id = v.activation_id::uuid
ON CONFLICT (id) DO NOTHING;
