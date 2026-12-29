export interface StartggQueue {
	streamName: string;
	activeSetId: number | null;
}

export interface StartggActiveSet {
	id: number;
	round: string;
	p1Name: string;
	p2Name: string;
	isDoubles: boolean;
	lPlacement: number;
	startedAt: number | null;
}

export interface StartggConfig {
	token: string;
	slug: string;
	selectedQueue: number;
	autoFollow: boolean;
	boThreshold: number;
}

export interface StartggState {
	tokenSet: boolean;
	slug: string;
	selectedQueue: number;
	queues: StartggQueue[];
	activeSet: StartggActiveSet | null;
	syncing: boolean;
	lastSyncAt: number | null;
	lastError: string | null;
	autoFollow: boolean;
	boThreshold: number;
}
