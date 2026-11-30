import {versionedWorkflowRoute} from '@/lib/versioned-shared-workflow';
import {equipmentWorkflowAdapter,equipmentWorkflowForRequest} from '@/lib/equipment-workflow';
const route=versionedWorkflowRoute(equipmentWorkflowAdapter);
export const GET=(request:Request)=>route.GET(request);
export const POST=(request:Request)=>versionedWorkflowRoute(equipmentWorkflowForRequest(request)).POST(request);
