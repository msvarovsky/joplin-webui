pipeline {
    agent { label 'FE builder agent' }

    environment {
        // Shown next to the app name, as v0.<build number>.
        APP_VERSION = "0.${env.BUILD_NUMBER}"
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Build') {
            steps {
                sh 'docker compose build'
            }
        }

        stage('Deploy') {
            steps {
                sh '''
                    docker rm -f Joplin-WebUI || true
                    docker network prune -f
                    docker compose up -d --remove-orphans
                '''
            }
        }
    }

    post {
        success { echo 'Build and deploy done.' }
        failure { echo 'Pipeline failed.' }
    }
}
