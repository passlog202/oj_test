ARG JAVA_RUNTIME_IMAGE
FROM ${JAVA_RUNTIME_IMAGE}
WORKDIR /app
COPY oj-backend/target/oj-backend-1.9.0.jar /app/oj-backend.jar
RUN mkdir /cases && chown 65532:65532 /cases
USER 65532:65532
ENTRYPOINT ["java", "-jar", "/app/oj-backend.jar"]
