import React, { useState, useEffect } from 'react';
import {
    createProfile,
    deactivateProfile,
    listProfiles,
    mapProfileSettings,
    mapProfileToStudent,
    saveProfileSettings,
    updateProfile,
} from '../services/backendProfiles';
import { useAuth } from '../contexts/AuthContext';
import LoginForm from './LoginForm';
import type { Student, StudentSettings, Story } from '../types/database';
import StudentEditor from './StudentEditor';
import GlobalConfigModal from './GlobalConfigModal';
import ApiKeyPanel from './ApiKeyPanel';
import AiModelPanel from './AiModelPanel';
import { t } from '../utils/messages';

// ID de docente por defecto para modo sin autenticación
const DEFAULT_TEACHER_ID = '00000000-0000-0000-0000-000000000001';

interface StudentWithData extends Student {
    student_settings: StudentSettings | null;
    stories: Story[];
}

interface TeacherPanelProps {
    onSwitchToStudent: () => void;
}

const TeacherPanel: React.FC<TeacherPanelProps> = ({ onSwitchToStudent }) => {
    const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
    const [students, setStudents] = useState<StudentWithData[]>([]);
    const [selectedStudent, setSelectedStudent] = useState<StudentWithData | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    // Modales
    const [showEditor, setShowEditor] = useState(false);
    const [showConfig, setShowConfig] = useState(false);

    const [editingStudent, setEditingStudent] = useState<StudentWithData | null>(null);
    const [activeTab, setActiveTab] = useState<'students' | 'stats' | 'credentials' | 'models'>('students');

    // Cargar estudiantes (automáticamente al iniciar sesión)
    useEffect(() => {
        if (isAuthenticated) {
            loadStudents();
        }
    }, [isAuthenticated]);

    const loadStudents = async () => {
        setIsLoading(true);
        try {
            const profiles = await listProfiles(false);

            const processedData = profiles.map(profile => ({
                ...mapProfileToStudent(profile),
                student_settings: mapProfileSettings(profile.settings),
                stories: [],
            }));

            setStudents(processedData as StudentWithData[]);
        } catch (err) {
            console.error('Error cargando estudiantes:', err);
        } finally {
            setIsLoading(false);
        }
    };

    const handleAddStudent = () => {
        setEditingStudent(null);
        setShowEditor(true);
    };

    const handleEditStudent = (student: StudentWithData) => {
        setEditingStudent(student);
        setShowEditor(true);
    };

    const handleDeleteStudent = async (studentId: string) => {
        if (!confirm('¿Estás seguro de desactivar este estudiante? Sus cuentos se conservan.')) {
            return;
        }

        try {
            await deactivateProfile(studentId);

            setStudents(prev => prev.filter(s => s.id !== studentId));
            if (selectedStudent?.id === studentId) {
                setSelectedStudent(null);
            }
        } catch (err) {
            console.error('Error eliminando estudiante:', err);
            alert('Error al eliminar estudiante');
        }
    };

    const handleSaveStudent = async (studentData: Partial<Student>, settingsData: Partial<StudentSettings>) => {
        try {
            let studentId = editingStudent?.id;

            if (studentId) {
                await updateProfile(studentId, {
                    name: studentData.name,
                    age: studentData.age ?? undefined,
                    birthdate: studentData.birthdate ?? undefined,
                    avatarIcon: studentData.avatar_icon ?? undefined,
                    notes: studentData.notes ?? undefined,
                    isActive: studentData.is_active ?? undefined,
                });
            } else {
                if (!studentData.name) {
                    throw new Error('El nombre del estudiante es obligatorio');
                }

                const created = await createProfile({
                    name: studentData.name,
                    age: studentData.age ?? undefined,
                    birthdate: studentData.birthdate ?? undefined,
                    avatarIcon: studentData.avatar_icon ?? undefined,
                    notes: studentData.notes ?? undefined,
                });
                studentId = created.id;
            }

            await saveProfileSettings(studentId, settingsData);

            setShowEditor(false);
            loadStudents();
        } catch (err) {
            console.error('Error guardando estudiante:', err);
            alert('Error al guardar estudiante');
        }
    };

    const handleToggleActive = async (student: Student) => {
        try {
            await updateProfile(student.id, { isActive: !student.is_active });
            loadStudents();
        } catch (err) {
            console.error('Error actualizando estudiante:', err);
        }
    };

    // Estadísticas
    const stats = {
        totalStudents: students.length,
        activeStudents: students.filter(s => s.is_active).length,
        totalStories: students.reduce((sum, s) => sum + (s.stories?.length || 0), 0),
        storiesThisWeek: students.reduce((sum, s) => {
            const oneWeekAgo = new Date();
            oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
            return sum + (s.stories?.filter(st =>
                new Date(st.created_at || '') > oneWeekAgo
            ).length || 0);
        }, 0)
    };

    const iconOptions = [
        'face', 'face_2', 'face_3', 'face_4', 'face_5', 'face_6',
        'emoji_people', 'accessibility_new', 'child_care', 'school'
    ];

    if (isAuthLoading) {
        return (
            <div className="min-h-[100dvh] flex items-center justify-center bg-background-dark">
                <span className="material-symbols-outlined text-5xl text-primary animate-spin">
                    progress_activity
                </span>
            </div>
        );
    }

    if (!isAuthenticated) {
        return <LoginForm onSuccess={() => undefined} />;
    }

    if (showEditor) {
        return (
            <StudentEditor
                student={editingStudent}
                onSave={handleSaveStudent}
                onCancel={() => setShowEditor(false)}
                iconOptions={iconOptions}
            />
        );
    }

    return (
        <div className="teacher-shell min-h-[100dvh] bg-background-dark text-white font-display">
            {/* Header */}
            <header className="teacher-header bg-surface-dark border-b border-border-accent px-6 py-4">
                <div className="teacher-header-inner max-w-7xl mx-auto flex items-center justify-between">
                    <div className="flex min-w-0 items-center gap-4">
                        <div className="size-10 bg-primary/20 text-primary flex items-center justify-center rounded-xl">
                            <span className="material-symbols-outlined">rocket</span>
                        </div>
                        <div>
                            <h1 className="text-xl font-black tracking-tighter">FUTURAR</h1>
                            <p className="text-xs text-gray-400">Panel Docente</p>
                        </div>
                    </div>

                    <div className="teacher-header-actions flex items-center gap-3">
                        <button
                            onClick={() => setShowConfig(true)}
                            className="p-2 min-w-11 min-h-11 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white transition-colors"
                            title="Configuración Global"
                        >
                            <span className="material-symbols-outlined">settings</span>
                        </button>
                        <div className="h-6 w-px bg-white/10 mx-2"></div>
                        <button
                            onClick={onSwitchToStudent}
                            className="bg-primary hover:bg-primary/80 text-white px-4 py-2 rounded-lg font-bold flex items-center gap-2 transition-colors"
                        >
                            <span className="material-symbols-outlined">school</span>
                            Ir a Modo Estudiante
                        </button>
                    </div>
                </div>
            </header>

            <div className="teacher-content max-w-7xl mx-auto p-6">
                {/* Tabs */}
                <div className="tabs-scroll flex gap-2 mb-6">
                    <button
                        onClick={() => setActiveTab('students')}
                        className={`px-6 py-3 rounded-xl font-bold transition-colors ${activeTab === 'students'
                            ? 'bg-primary text-white'
                            : 'bg-surface-dark text-gray-400 hover:text-white'
                            }`}
                    >
                        <span className="material-symbols-outlined mr-2 align-middle">group</span>
                        Mis Estudiantes
                    </button>
                    <button
                        onClick={() => setActiveTab('stats')}
                        className={`px-6 py-3 rounded-xl font-bold transition-colors ${activeTab === 'stats'
                            ? 'bg-primary text-white'
                            : 'bg-surface-dark text-gray-400 hover:text-white'
                            }`}
                    >
                        <span className="material-symbols-outlined mr-2 align-middle">analytics</span>
                        Estadísticas
                    </button>
                    <button
                        onClick={() => setActiveTab('credentials')}
                        className={`px-6 py-3 rounded-xl font-bold transition-colors ${activeTab === 'credentials'
                            ? 'bg-primary text-white'
                            : 'bg-surface-dark text-gray-400 hover:text-white'
                            }`}
                    >
                        <span className="material-symbols-outlined mr-2 align-middle">key</span>
                        {t('credentials.tab')}
                    </button>
                    <button
                        onClick={() => setActiveTab('models')}
                        className={`px-6 py-3 rounded-xl font-bold transition-colors ${activeTab === 'models'
                            ? 'bg-primary text-white'
                            : 'bg-surface-dark text-gray-400 hover:text-white'
                            }`}
                    >
                        <span className="material-symbols-outlined mr-2 align-middle">tune</span>
                        {t('models.tab')}
                    </button>
                </div>

                {/* Content */}
                {activeTab === 'credentials' && <ApiKeyPanel />}

                {activeTab === 'models' && <AiModelPanel />}

                {activeTab === 'stats' && (
                    <div className="teacher-grid teacher-stats-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
                        <div className="bg-surface-dark rounded-2xl p-6 border border-border-accent">
                            <div className="flex items-center gap-4">
                                <span className="material-symbols-outlined text-4xl text-blue-400">group</span>
                                <div>
                                    <p className="text-3xl font-black">{stats.totalStudents}</p>
                                    <p className="text-sm text-gray-400">Estudiantes</p>
                                </div>
                            </div>
                        </div>
                        {/* Más stats simplificadas por ahora */}
                        <div className="bg-surface-dark rounded-2xl p-6 border border-border-accent">
                            <div className="flex items-center gap-4">
                                <span className="material-symbols-outlined text-4xl text-purple-400">auto_stories</span>
                                <div>
                                    <p className="text-3xl font-black">{stats.totalStories}</p>
                                    <p className="text-sm text-gray-400">Historias</p>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {activeTab === 'students' && (
                    <>
                        <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
                            <h2 className="text-2xl font-bold break-words">
                                {students.length} Estudiantes
                            </h2>
                            <button
                                onClick={handleAddStudent}
                                className="px-6 py-3 bg-primary hover:bg-primary/80 rounded-xl font-bold flex items-center gap-2 transition-colors"
                            >
                                <span className="material-symbols-outlined">person_add</span>
                                Agregar
                            </button>
                        </div>

                        {isLoading ? (
                            <div className="flex justify-center py-20"><span className="material-symbols-outlined animate-spin text-4xl">progress_activity</span></div>
                        ) : (
                            <div className="teacher-grid teacher-students-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {students.map(student => (
                                    <div
                                        key={student.id}
                                        className="bg-surface-dark rounded-2xl p-6 border border-border-accent hover:border-primary/50 transition-all cursor-pointer"
                                        onClick={() => setSelectedStudent(selectedStudent?.id === student.id ? null : student)}
                                    >
                                        <div className="flex justify-between items-start mb-4">
                                            <div className="flex items-center gap-3">
                                                <div className="size-12 rounded-full bg-primary/20 flex items-center justify-center text-primary">
                                                    <span className="material-symbols-outlined text-2xl">{student.avatar_icon || 'face'}</span>
                                                </div>
                                                <div className="min-w-0">
                                                    <h3 className="font-bold text-lg break-words">{student.name}</h3>
                                                    <div className="flex gap-2 text-xs text-gray-400 mt-1">
                                                        <span>{student.age || '?'} años</span>
                                                        <span>•</span>
                                                        <span>{student.stories?.length || 0} historias</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <span className={`size-3 rounded-full ${student.is_active ? 'bg-green-500' : 'bg-gray-500'}`}></span>
                                        </div>

                                        {/* Config Bagdes */}
                                        {student.student_settings && (
                                            <div className="flex gap-2 mb-4">
                                                <span className="px-2 py-1 bg-white/5 rounded text-xs text-gray-400">
                                                    {student.student_settings.scan_interval ? (student.student_settings.scan_interval / 1000) + 's' : '3s'}
                                                </span>
                                                <span className="px-2 py-1 bg-white/5 rounded text-xs text-gray-400">
                                                    {student.student_settings.voice_feedback ? 'Voz ON' : 'Voz OFF'}
                                                </span>
                                            </div>
                                        )}

                                        <div className="flex gap-2 pt-4 border-t border-border-accent">
                                            <button onClick={(e) => { e.stopPropagation(); handleEditStudent(student); }} className="flex-1 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-sm">Editar</button>
                                            <button onClick={(e) => { e.stopPropagation(); handleToggleActive(student); }} className="flex-1 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-sm">{student.is_active ? 'Desactivar' : 'Activar'}</button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Modals */}
            {showConfig && <GlobalConfigModal onClose={() => setShowConfig(false)} teacherId={DEFAULT_TEACHER_ID} />}
        </div>
    );
};

export default TeacherPanel;
