/**
 * Demo notes written by the group for tests and the demo run (synthetic study
 * notes, not real student data). User A owns OS + DB notes; user B owns one
 * note that must never appear in user A's results.
 */
const USER_A = '64b000000000000000000001';
const USER_B = '64b000000000000000000002';
const SUBJECT_OS = '64c000000000000000000001';
const SUBJECT_DB = '64c000000000000000000002';
const SUBJECT_B = '64c000000000000000000003';

const notes = [
  {
    id: '64d000000000000000000001',
    userId: USER_A,
    subjectId: SUBJECT_OS,
    subjectName: 'Operating Systems',
    title: 'Deadlocks – Lecture 7',
    fileType: 'pdf',
    status: 'ready',
    extractedText:
      'A deadlock is a situation in which a set of processes are blocked because each process is holding a resource ' +
      'and waiting for another resource held by some other process. The four Coffman conditions are mutual exclusion, ' +
      'hold and wait, no preemption and circular wait. Deadlock prevention breaks one of these conditions. The banker\'s ' +
      'algorithm is used for deadlock avoidance, and a resource allocation graph can be used for detection.'
  },
  {
    id: '64d000000000000000000002',
    userId: USER_A,
    subjectId: SUBJECT_OS,
    subjectName: 'Operating Systems',
    title: 'CPU Scheduling',
    fileType: 'pdf',
    status: 'ready',
    extractedText:
      'CPU scheduling decides which ready process runs next. First-come first-served is simple but suffers from the ' +
      'convoy effect. Shortest job first minimises average waiting time. Round robin gives each process a time quantum ' +
      'and is used in time-sharing systems. Starvation can happen in priority scheduling; ageing raises the priority of ' +
      'processes that wait for a long time.'
  },
  {
    id: '64d000000000000000000003',
    userId: USER_A,
    subjectId: SUBJECT_OS,
    subjectName: 'Operating Systems',
    title: 'Virtual Memory and Paging',
    fileType: 'word',
    status: 'ready',
    extractedText:
      'Virtual memory lets a program use more memory than is physically installed. Memory is divided into fixed-size ' +
      'pages and frames. A page table maps virtual pages to physical frames. A page fault occurs when the page is not in ' +
      'main memory, and the operating system loads it from disk. Thrashing happens when the system spends more time ' +
      'swapping pages than executing processes. LRU and FIFO are common page replacement algorithms.'
  },
  {
    id: '64d000000000000000000004',
    userId: USER_A,
    subjectId: SUBJECT_DB,
    subjectName: 'Database Systems',
    title: 'Normalization',
    fileType: 'text',
    status: 'ready',
    extractedText:
      'Normalization organises tables to reduce redundancy and update anomalies. First normal form requires atomic ' +
      'values. Second normal form removes partial dependency on a composite key. Third normal form removes transitive ' +
      'dependency. BCNF requires every determinant to be a candidate key.'
  },
  {
    id: '64d000000000000000000005',
    userId: USER_A,
    subjectId: SUBJECT_DB,
    subjectName: 'Database Systems',
    title: 'Transactions and ACID',
    fileType: 'pdf',
    status: 'ready',
    extractedText:
      'A transaction is a logical unit of work. ACID stands for atomicity, consistency, isolation and durability. ' +
      'Two-phase locking guarantees conflict serializability. Concurrent transactions can deadlock when each waits for ' +
      'a lock held by the other; the DBMS detects this with a wait-for graph and aborts one transaction.'
  },
  {
    id: '64d000000000000000000006',
    userId: USER_A,
    subjectId: SUBJECT_OS,
    subjectName: 'Operating Systems',
    title: 'Scanned whiteboard photo',
    fileType: 'image',
    status: 'failed',
    extractedText: null
  },
  {
    id: '64d000000000000000000007',
    userId: USER_B,
    subjectId: SUBJECT_B,
    subjectName: 'Private Subject',
    title: 'User B private deadlock notes',
    fileType: 'text',
    status: 'ready',
    extractedText: 'PRIVATE: deadlock waiting forever processes stuck resource circular wait – belongs to user B only.'
  }
];

module.exports = { USER_A, USER_B, SUBJECT_OS, SUBJECT_DB, SUBJECT_B, notes };
